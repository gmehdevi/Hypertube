import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CommentsService } from './comments.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { UpdateCommentDto } from './dto/update-comment.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

@Controller({
  path: '',
  version: '1',
})
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Get('comments')
  findLatest(@Query('limit') limit?: string) {
    const numericLimit = limit ? parseInt(limit, 10) : undefined;
    return this.commentsService.findLatest(numericLimit || 50);
  }

  @Get('comments/:id')
  findOne(@Param('id') id: string) {
    return this.commentsService.findOne(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('movies/:movieId/comments')
  findForMovie(@Param('movieId') movieId: string) {
    return this.commentsService.findByMovie(movieId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('comments')
  create(@Body() dto: CreateCommentDto, @CurrentUser() user: User) {
    if (!dto.movieId) {
      throw new BadRequestException('movieId is required');
    }
    return this.commentsService.create(dto, user);
  }

  @UseGuards(JwtAuthGuard)
  @Post('movies/:movieId/comments')
  createForMovie(@Param('movieId') movieId: string, @Body() dto: UpdateCommentDto, @CurrentUser() user: User) {
    return this.commentsService.create({ ...dto, movieId }, user);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('comments/:id')
  update(@Param('id') id: string, @Body() dto: UpdateCommentDto, @CurrentUser() user: User) {
    return this.commentsService.update(id, dto, user);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('comments/:id')
  remove(@Param('id') id: string, @CurrentUser() user: User) {
    return this.commentsService.remove(id, user);
  }
}
