import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  NotFoundException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from './entities/user.entity';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import * as path from 'path';
import * as fs from 'fs';
import { UserStatsService } from '../user-status/user-stats.service';

const AVATAR_UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'avatars');

const ensureAvatarDir = async () => {
  await fs.promises.mkdir(AVATAR_UPLOAD_DIR, { recursive: true });
};

@Controller({
  path: 'users',
  version: '1',
})
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly userStatsService: UserStatsService,
  ) {}

  @Get()
  async findAll() {
    const users = await this.usersService.findAll();
    // Public listing is restricted to basic information as described
    // in the subject: id and username only.
    return users.map((u) => ({
      id: u.id,
      username: u.username,
    }));
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: User) {
    return this.usersService.sanitize(user);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/stats')
  async meStats(@CurrentUser() user: User) {
    return this.userStatsService.forUser(user.id);
  }

  @Get(':id/public')
  async findOnePublic(@Param('id') id: string) {
    const user = await this.usersService.findPublicById(id);
    return user;
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  async findOne(@Param('id') id: string) {
    const user = await this.usersService.findById(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      profilePictureUrl: user.avatarUrl ?? null,
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/stats')
  async statsForUser(@Param('id') id: string) {
    return this.userStatsService.forUser(id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  async update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto, @CurrentUser() user: User) {
    if (!user || user.id !== id) {
      throw new ForbiddenException();
    }
    const updated = await this.usersService.update(id, updateUserDto);
    return this.usersService.sanitize(updated);
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/avatar')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: async (_req, _file, cb) => {
          try {
            await ensureAvatarDir();
          } catch (err) {
            return cb(err as Error, AVATAR_UPLOAD_DIR);
          }
          cb(null, AVATAR_UPLOAD_DIR);
        },
        filename: (_req, file, cb) => {
          const ext = path.extname(file.originalname) || '.png';
          const safeName = `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;
          cb(null, safeName);
        },
      }),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const allowed = ['image/jpeg', 'image/png', 'image/webp'];
        if (!allowed.includes(file.mimetype)) {
          return cb(new BadRequestException('Only jpeg/png/webp images are allowed') as any, false);
        }
        cb(null, true);
      },
    }),
  )
  async uploadAvatar(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: User) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    const relativeUrl = `/uploads/avatars/${file.filename}`;
    const updated = await this.usersService.update(user.id, { avatarUrl: relativeUrl });
    return this.usersService.sanitize(updated);
  }
}
