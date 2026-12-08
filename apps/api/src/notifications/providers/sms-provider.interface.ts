export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

export interface SmsSendInput {
  to: string;
  message: string;
}

export interface SmsSendResult {
  provider: string;
  messageId: string;
  maskedRecipient: string;
}

export interface SmsProvider {
  sendSms(input: SmsSendInput): Promise<SmsSendResult>;
}
