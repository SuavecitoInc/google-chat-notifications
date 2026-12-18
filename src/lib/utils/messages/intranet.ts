/* eslint-disable camelcase */
import type { IntranetAlertPayload } from '../../types/intranet.js';

const SEVERITY_META: Record<string, { emoji: string }> = {
  info: { emoji: '💬' },
  success: { emoji: '✅' },
  warning: { emoji: '⚠️' },
  error: { emoji: '🚨' },
};

type Widget =
  | { textParagraph: { text: string } }
  | { decoratedText: { topLabel: string; text: string } }
  | {
      buttonList: {
        buttons: Array<{ text: string; onClick: { openLink: { url: string } } }>;
      };
    };

/** Google Chat reads a few HTML tags in text, so escape user supplied text. */
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const createIntranetCard = (payload: IntranetAlertPayload) => {
  const meta = SEVERITY_META[payload.severity] ?? SEVERITY_META.info;
  const widgets: Widget[] = [];

  if (payload.message) {
    widgets.push({ textParagraph: { text: esc(payload.message) } });
  }
  payload.fields?.forEach((f) => {
    widgets.push({
      decoratedText: { topLabel: esc(f.label), text: esc(f.value) },
    });
  });
  if (payload.url) {
    widgets.push({
      buttonList: {
        buttons: [
          {
            text: payload.buttonText || 'Open',
            onClick: { openLink: { url: payload.url } },
          },
        ],
      },
    });
  }

  return {
    cardsV2: [
      {
        cardId: `intranet-${payload.kind}-${Date.now()}`,
        card: {
          header: {
            title: `${meta.emoji} ${payload.title}`,
            subtitle: payload.subtitle
              ? `Suavenet • ${payload.subtitle}`
              : 'Suavenet',
          },
          sections: widgets.length ? [{ widgets }] : [],
        },
      },
    ],
  };
};

export default createIntranetCard;
