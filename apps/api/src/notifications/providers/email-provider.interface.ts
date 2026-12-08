export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

export interface EmailSendInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  provider: string;
  messageId: string;
}

export interface EmailProvider {
  sendEmail(input: EmailSendInput): Promise<EmailSendResult>;
}
