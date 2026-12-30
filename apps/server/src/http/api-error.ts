import { HttpException, type HttpStatus } from '@nestjs/common';

/** The error format of docs/DESIGN.md, section 6. The website acts on `code` and `data`. */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, message: string, data: object = {}) {
    super({ code, message, data }, status);
  }
}
