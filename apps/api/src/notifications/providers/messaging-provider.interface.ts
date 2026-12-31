import type { MessagingChannel, MessagingPurpose } from '@dokandesk/shared';

export interface MessagingSendInput {
  to: string;
  channel: MessagingChannel;
  message: string;
  purpose?: MessagingPurpose;
  metadata?: Record<string, unknown>;
}

export interface MessagingSendResult {
  provider: string;
  channel: MessagingChannel;
  messageId: string;
  maskedRecipient: string;
}

export interface MessagingProvider {
  readonly code: string;
  readonly channel: MessagingChannel;
  readonly displayName: string;

  sendMessage(input: MessagingSendInput): Promise<MessagingSendResult>;
}
