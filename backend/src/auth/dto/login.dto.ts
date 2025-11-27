import { IsBoolean, IsEmail, IsOptional, IsString, Length } from 'class-validator';

export class LoginDto {
  @IsString()
  @Length(3, 128)
  usernameOrEmail!: string;

  @IsString()
  @Length(8, 64)
  password!: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}
