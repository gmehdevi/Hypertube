import { ExecutionContext, Injectable, UnauthorizedException, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  canActivate(context: ExecutionContext) {
    return super.canActivate(context);
  }

  handleRequest(err: unknown, user: any) {
    if (err || !user) {
      this.logger.debug(
        `JwtAuthGuard.handleRequest: unauthorized request err=${
          (err as any)?.message || String(err || '')
        } userPresent=${!!user}`,
      );
      throw err || new UnauthorizedException();
    }
    return user;
  }
}
