import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { json, NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config';

export function configureApplication(app: INestApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  app.use(helmet());
  app.enableCors({
    origin: [...config.webOrigins],
    methods: ['GET', 'HEAD', 'OPTIONS', 'POST', 'PATCH', 'DELETE'],
    credentials: true,
  });
  // Two bounded 48 KiB images expand to about 128 KiB in one atomic profile
  // edit. Keep the usual 100 KiB JSON limit everywhere else.
  const profileJson = json({ limit: 160 * 1024 });
  app.use('/api/v1/users/me', (request: Request, response: Response, next: NextFunction) => {
    if (request.method === 'PATCH' && request.path === '/') return profileJson(request, response, next);
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Amounts remain exact when future APIs serialize database BIGINT values.
  app.getHttpAdapter().getInstance().set('json replacer', (_key: string, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value);
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  if (config.apiDocsEnabled) {
    const definition = new DocumentBuilder()
      .setTitle('LiveStar API')
      .setDescription('LiveStar accounts, live video, and chat API.')
      .setVersion('0.4.0')
      .addBearerAuth()
      .addCookieAuth('livestar_refresh')
      .addTag('Health')
      .addTag('Platform')
      .build();
    const document = SwaggerModule.createDocument(app, definition);
    SwaggerModule.setup('api/docs', app, document, {
      jsonDocumentUrl: '/api/openapi.json',
      swaggerOptions: { supportedSubmitMethods: [] },
    });
  }
  app.enableShutdownHooks();
}

export async function createApplication(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'warn', 'error'],
    abortOnError: false,
  });
  configureApplication(app);
  return app;
}
