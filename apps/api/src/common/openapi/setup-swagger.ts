import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { PublicApiModule } from '../../integrations/public-api.module.js';

export function setupOpenApiDocs(app: INestApplication): void {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('DokanDesk API')
    .setDescription(
      'Multi-tenant SME Shop Management Platform API (POS, Inventory, Dues, Accounts)',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Enter JWT access token',
        in: 'header',
      },
      'JWT-auth',
    )
    .addApiKey(
      {
        type: 'apiKey',
        name: 'x-api-key',
        in: 'header',
        description: 'Tenant Public API key (ddk_live_...)',
      },
      'api-key',
    )
    .addTag('Health', 'System health and readiness checks')
    .addTag('Tenants', 'Multi-tenant management and branch administration')
    .addTag('Auth', 'Authentication and token lifecycle')
    .addTag('Public API v1', 'Versioned external API authenticated via tenant API keys')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'DokanDesk API Documentation',
  });

  const publicApiConfig = new DocumentBuilder()
    .setTitle('DokanDesk Public API v1')
    .setDescription(
      'Versioned tenant-scoped Public API for reading products, branch stock, sales, and creating orders using hashed API keys (`x-api-key`) with per-key rate limits.',
    )
    .setVersion('1.0.0')
    .addApiKey(
      {
        type: 'apiKey',
        name: 'x-api-key',
        in: 'header',
        description: 'Tenant API key generated in Settings -> API Keys & Webhooks',
      },
      'api-key',
    )
    .addTag('Public API v1', 'External integration endpoints (/public/v1)')
    .build();

  const publicDocument = SwaggerModule.createDocument(app, publicApiConfig, {
    include: [PublicApiModule],
  });
  SwaggerModule.setup('public/v1/docs', app, publicDocument, {
    customSiteTitle: 'DokanDesk Public API v1 Docs',
    jsonDocumentUrl: 'public/v1/openapi.json',
  });
}
