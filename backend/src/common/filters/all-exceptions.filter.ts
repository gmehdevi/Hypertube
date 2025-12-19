import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const isHttp = exception instanceof HttpException;
    let status = isHttp ? (exception as HttpException).getStatus() : HttpStatus.BAD_REQUEST;
    if (status >= 500) {
      status = HttpStatus.BAD_REQUEST;
    }

    let message: unknown = 'Request failed';
    if (isHttp) {
      const payload = (exception as HttpException).getResponse();
      if (typeof payload === 'string') {
        message = payload;
      } else if (payload && typeof (payload as any).message !== 'undefined') {
        message = (payload as any).message;
      }
    }

    response.status(status).json({
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
