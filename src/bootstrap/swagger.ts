import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

function buildDoc(title: string, description: string, tag: string) {
  return new DocumentBuilder()
    .setTitle(title)
    .setDescription(description)
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', in: 'header' }, 'JWT-auth')
    .addCookieAuth('access_token')
    .addTag(tag)
    .build();
}

export function setupSwagger(app: INestApplication): void {
  const adminDoc = SwaggerModule.createDocument(app, buildDoc('Admin API', 'Admin dashboard endpoints', 'Admin'));
  SwaggerModule.setup('api/docs/admin', app, adminDoc, { swaggerOptions: { persistAuthorization: true } });

  const webDoc = SwaggerModule.createDocument(app, buildDoc('Web API', 'Web app endpoints', 'Web'));
  SwaggerModule.setup('api/docs/web', app, webDoc, { swaggerOptions: { persistAuthorization: true } });

  const mobileDoc = SwaggerModule.createDocument(app, buildDoc('Mobile API', 'Flutter/mobile endpoints', 'Mobile'));
  SwaggerModule.setup('api/docs/mobile', app, mobileDoc, { swaggerOptions: { persistAuthorization: true } });

  const publicDoc = SwaggerModule.createDocument(app, buildDoc('Public API', 'Public read-only endpoints', 'Public'));
  SwaggerModule.setup('api/docs/public', app, publicDoc, { swaggerOptions: { persistAuthorization: true } });

  // Full combined doc for development
  const fullConfig = buildDoc('SaaS API (Full)', 'All endpoints combined', 'All');
  const fullDoc = SwaggerModule.createDocument(app, fullConfig);
  SwaggerModule.setup('api/docs', app, fullDoc, { swaggerOptions: { persistAuthorization: true } });
}
