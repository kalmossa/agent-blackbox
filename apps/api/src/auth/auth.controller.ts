import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { CONFIG, type Config } from '../config.js';
import { validate } from '../validate.js';
import { AccessGuard, assertSameOrigin, COOKIE, CurrentActor, Require, TenantId } from './access.guard.js';
import { type Actor, AuthService, hashToken, LOGIN_MS } from './auth.service.js';

const credentials = z.object({ name: z.string().min(1).max(64), password: z.string().min(1).max(256), code: z.string().max(40).optional() });
const publicUser = ({ name, role, totp, totpMissing }: Actor) => ({ name, role, totp, totpMissing });

@Controller('v1')
export class AuthController {
  private readonly cookie: CookieOptions;

  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CONFIG) config: Config,
  ) {
    // httpOnly : un script injecté dans la page ne peut pas lire le jeton.
    this.cookie = { httpOnly: true, sameSite: 'strict', secure: config.COOKIE_SECURE, path: '/' };
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    assertSameOrigin(req);
    const { name, password, code } = validate(credentials, body);
    const token = await this.auth.login(name, password, req.ip ?? '', code);
    res.cookie(COOKIE, token, { ...this.cookie, maxAge: LOGIN_MS });
    return publicUser((await this.auth.find(hashToken(token)))!);
  }

  @Post('auth/logout')
  @HttpCode(204)
  @UseGuards(AccessGuard)
  @Require('READER')
  async logout(@CurrentActor() actor: Actor, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(actor);
    res.clearCookie(COOKIE, this.cookie);
  }

  @Get('auth/me')
  @UseGuards(AccessGuard)
  @Require('READER')
  me(@CurrentActor() actor: Actor) {
    return publicUser(actor);
  }

  @Post('auth/totp/start')
  @HttpCode(200)
  @UseGuards(AccessGuard)
  @Require('READER')
  startTotp(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.auth.startTotp(actor, validate(credentials.pick({ password: true }), body).password);
  }

  @Post('auth/totp/confirm')
  @HttpCode(200)
  @UseGuards(AccessGuard)
  @Require('READER')
  async confirmTotp(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const { code } = validate(z.object({ code: z.string().max(40) }), body);
    return { recoveryCodes: await this.auth.confirmTotp(actor, code) };
  }

  @Get('audit')
  @UseGuards(AccessGuard)
  @Require('OPERATOR')
  list(@TenantId() tenantId: string) {
    return this.audit.list(tenantId);
  }
}
