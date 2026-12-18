import { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { JwksClient } from 'jwks-rsa';

dotenv.config();

type Source = 'netlify' | 'sentry' | 'mongodb' | 'netsuite';

type Config = {
  [key in Source]: {
    type: 'jwt' | 'digest';
    key: string;
    secret: string;
    algorithm: 'SHA256' | 'SHA1';
    encoding?: 'hex' | 'base64';
  };
};

const config: Config = {
  netlify: {
    type: 'jwt',
    key: 'x-webhook-signature',
    secret: process.env.NETLIFY_CLIENT_SECRET,
    algorithm: 'SHA256',
  },
  sentry: {
    type: 'digest',
    key: 'sentry-hook-signature',
    secret: process.env.SENTRY_CLIENT_SECRET,
    algorithm: 'SHA256',
    encoding: 'hex',
  },
  mongodb: {
    type: 'digest',
    key: 'x-mms-signature',
    secret: process.env.MONGODB_SECRET,
    algorithm: 'SHA1',
    encoding: 'base64',
  },
  netsuite: {
    type: 'digest',
    key: 'x-chat-signature',
    secret: process.env.NETSUITE_SECRET,
    algorithm: 'SHA256',
    encoding: 'hex',
  },
};

function verifySignature(source: Source) {
  return (req: Request, res: Response, next: NextFunction) => {
    const { secret, algorithm, encoding = 'hex', key } = config[source];
    const signature = req.get(key);

    const hmac = crypto
      .createHmac(algorithm, secret)
      .update(req.rawBody, 'utf8') // removed hex
      .digest(encoding);

    if (hmac === signature) {
      console.log('+++++++++++++++++ REQUEST VERIFIED +++++++++++++++++>');
      next();
    } else {
      console.log('+++++++++++++++++ ERROR - FORBIDDEN +++++++++++++++++>');
      res.status(403).json({
        success: false,
        error: 'Forbidden',
      });
    }
  };
}

export function verifyNetSuiteSignature(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const { secret, algorithm, encoding = 'hex', key } = config.netsuite;
  // NetSuite seems to send the signature in uppercase, so we normalize it to lowercase for comparison.
  const signature = req.get(key)?.toLowerCase();

  const hmac = crypto
    .createHmac(algorithm, secret)
    .update(req.rawBody, 'utf8') // removed hex
    .digest(encoding)
    ?.toLowerCase();

  if (hmac === signature) {
    console.log('+++++++++++++++++ REQUEST VERIFIED +++++++++++++++++>');
    next();
  } else {
    console.log('+++++++++++++++++ ERROR - FORBIDDEN +++++++++++++++++>');
    res.status(403).json({
      success: false,
      error: 'Forbidden',
    });
  }
}

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

/**
 * The intranet signs the exact JSON body (SHA-256 HMAC, hex) with INTRANET_SECRET and puts the digest in
 * x-intranet-signature. The body must carry a timestamp within 5 minutes, so a captured request cannot
 * be replayed later. A missing secret fails closed.
 */
export function verifyIntranetSignature(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const secret = process.env.INTRANET_SECRET;
  if (!secret) {
    console.log('+++++++++++++++++ INTRANET_SECRET NOT SET +++++++++++++++++>');
    return res
      .status(503)
      .json({ success: false, error: 'Intranet webhook is not configured' });
  }

  const signature = (req.get('x-intranet-signature') ?? '').toLowerCase();
  const expected = crypto
    .createHmac('sha256', secret)
    .update(req.rawBody ?? '', 'utf8')
    .digest('hex');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  const signed = a.length === b.length && crypto.timingSafeEqual(a, b);

  const sentAt = Date.parse(req.body?.timestamp);
  const fresh =
    Number.isFinite(sentAt) && Math.abs(Date.now() - sentAt) <= REPLAY_WINDOW_MS;

  if (signed && fresh) {
    console.log('+++++++++++++++++ REQUEST VERIFIED +++++++++++++++++>');
    return next();
  }
  console.log('+++++++++++++++++ ERROR - FORBIDDEN +++++++++++++++++>');
  return res.status(403).json({ success: false, error: 'Forbidden' });
}

function verifyJWT(source: Source) {
  return (req: Request, res: Response, next: NextFunction) => {
    const { secret, key } = config[source];
    const webToken = req.get(key) as string;

    const decoded = jwt.verify(webToken, secret);
    if (decoded && (decoded as any)?.iss === 'netlify') {
      console.log('+++++++++++++++++ REQUEST VERIFIED +++++++++++++++++>');
      next();
    } else {
      console.log('+++++++++++++++++ ERROR - FORBIDDEN +++++++++++++++++>');
      res.status(403).json({
        success: false,
        error: 'Forbidden',
      });
    }
  };
}

export function verifyRequest(source: Source) {
  const { type } = config[source];
  if (type === 'digest') {
    return verifySignature(source);
  }
  return verifyJWT(source);
}

const GOOGLE_CHAT_PROJECT_NUMBER = process.env.PROJECT_NUMBER;

const jwksClient = new JwksClient({
  jwksUri:
    'https://www.googleapis.com/service_accounts/v1/jwk/chat@system.gserviceaccount.com',
  cache: true,
});

async function verifyChat(request: Request): Promise<boolean> {
  const prefix = 'Bearer ';
  const authHeader = request.header('Authorization') as string;
  const token = authHeader?.startsWith(prefix)
    ? authHeader.slice(prefix.length)
    : null;

  if (!token) {
    return false;
  }

  return new Promise<boolean>((resolve, reject) => {
    const getKey = (
      header: jwt.JwtHeader,
      callback: (err: Error | null, key: string) => void
    ) => {
      jwksClient.getSigningKey(header.kid, (err, key) => {
        const signingKey = key?.getPublicKey();
        if (!signingKey) {
          callback(new Error('Invalid signing key'), '');
        } else {
          callback(null, signingKey);
        }
      });
    };

    jwt.verify(
      token,
      getKey,
      {
        audience: GOOGLE_CHAT_PROJECT_NUMBER,
        issuer: 'chat@system.gserviceaccount.com',
      },
      (err: any, _decoded) => {
        if (err) {
          // eslint-disable-next-line prefer-promise-reject-errors
          reject(false);
        } else {
          resolve(true);
        }
      }
    );
  });
}

export async function verifyChatRequest(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const isVerified = await verifyChat(req);

  if (!isVerified) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden',
    });
  }

  return next();
}

export default {};
