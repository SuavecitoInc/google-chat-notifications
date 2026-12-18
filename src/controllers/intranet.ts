import type { Request, Response } from 'express';
import { z } from 'zod';

import { createClientWithAppCredentials } from '../lib/utils/authentication.js';
import { createIntranetCard } from '../lib/utils/messages/intranet.js';

const intranetAlertSchema = z.object({
  source: z.literal('intranet').default('intranet'),
  kind: z.string().min(1).max(60),
  title: z.string().min(1).max(200),
  subtitle: z.string().max(200).optional(),
  message: z.string().max(2000).optional(),
  severity: z.enum(['info', 'success', 'warning', 'error']).default('info'),
  url: z.string().url().max(2000).optional(),
  buttonText: z.string().max(40).optional(),
  fields: z
    .array(
      z.object({ label: z.string().max(60), value: z.string().max(500) })
    )
    .max(20)
    .optional(),
  timestamp: z.string().datetime(),
});

export const intranetNotification = async (req: Request, res: Response) => {
  const { space } = req.params;
  const parsed = intranetAlertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: 'Invalid payload', details: parsed.error.flatten() });
  }

  const card = createIntranetCard(parsed.data);

  try {
    const chatClient = createClientWithAppCredentials();
    await chatClient.createMessage({ parent: `spaces/${space}`, message: card });
    return res.status(200).send('Webhook received.');
  } catch (err) {
    console.error('Failed to post intranet alert to Chat:', err);
    return res.status(502).json({ error: 'Failed to post to Google Chat' });
  }
};

export default intranetNotification;
