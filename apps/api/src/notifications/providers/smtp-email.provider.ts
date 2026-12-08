import { Inject, Injectable } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { AppLoggerService } from '../../common/logger/logger.service.js';
import type { EmailProvider, EmailSendInput, EmailSendResult } from './email-provider.interface.js';

@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  private transporter: Transporter;
  private readonly fromAddress: string;
  private readonly isTestMode: boolean;

  constructor(@Inject(AppLoggerService) private readonly logger: AppLoggerService) {
    this.isTestMode = process.env.NODE_ENV === 'test' && process.env.SMTP_ENABLED_IN_TEST !== 'true';
    this.fromAddress = process.env.SMTP_FROM || 'noreply@dokandesk.local';

    if (this.isTestMode) {
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
    } else {
      const user = process.env.SMTP_USER || '';
      const pass = process.env.SMTP_PASS || '';
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'localhost',
        port: Number(process.env.SMTP_PORT || 1025),
        secure: false,
        ...(user && pass ? { auth: { user, pass } } : {}),
      });
    }
  }

  async sendEmail(input: EmailSendInput): Promise<EmailSendResult> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    const messageId = info.messageId || `email-${Date.now()}`;
    this.logger.log(
      `Email dispatched via ${this.isTestMode ? 'json-test' : 'smtp'} (${messageId}): ${input.subject}`,
      'SmtpEmailProvider',
    );

    return {
      provider: this.isTestMode ? 'nodemailer-test' : 'smtp',
      messageId,
    };
  }
}
