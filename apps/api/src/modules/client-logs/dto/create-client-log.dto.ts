import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class CreateClientLogDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2500)
  stack?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  userAgent?: string;
}
