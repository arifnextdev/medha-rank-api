import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

@Injectable()
export class UploadService {
  private s3Client: S3Client;
  private readonly logger = new Logger(UploadService.name);

  constructor(private configService: ConfigService) {
    const region = this.configService.get<string>('AWS_REGION') || 'us-east-1';
    const endpoint = this.configService.get<string>('AWS_ENDPOINT');
    const accessKeyId =
      this.configService.get<string>('AWS_ACCESS_KEY_ID') || 'dummy';
    const secretAccessKey =
      this.configService.get<string>('AWS_SECRET_ACCESS_KEY') || 'dummy';
    this.s3Client = new S3Client({
      region,
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  // ========= Upload file to S3 =========
  private async s3_upload(
    file: Buffer,
    bucket: string,
    name: string,
    mimetype: string,
  ) {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: name,
      Body: file,
      ACL: 'public-read',
      ContentType: mimetype,
      ContentDisposition: 'inline',
      CacheControl: 'public, max-age=31536000, immutable',
    });

    try {
      await this.s3Client.send(command);
      const endpoint = this.configService.get<string>('AWS_ENDPOINT') || `https://${bucket}.s3.amazonaws.com`;
      return {
        Location: `${endpoint}/${name}`,
        Key: name,
        Bucket: bucket,
      };
    } catch (e) {
      this.logger.error('S3 upload failed', e);
      throw new InternalServerErrorException('File upload failed');
    }
  }

  // ========= Upload file entry point =========
  public async uploadFile(
    file: any,
    folderName: string,
  ): Promise<{ Location?: string; Key: string; Bucket?: string }> {
    file.originalname = file.originalname.trim().replace(/\s/g, '-');
    // content hash to version the object key for immutable caching
    const hash = createHash('sha1')
      .update(file.buffer)
      .digest('hex')
      .slice(0, 12);
    const newFileName = `${folderName}/${hash}-${Date.now()}-${file.originalname}`;

    if (this.configService.get('DISABLE_LOCAL_STORAGE') === 'true') {
      return this.s3_upload(
        file.buffer,
        this.configService.get('AWS_BUCKET_NAME') as string,
        newFileName,
        file.mimetype,
      );
    }

    const localStoragePath = path.join('storage', newFileName);
    fs.mkdirSync(path.dirname(localStoragePath), { recursive: true });
    fs.writeFileSync(localStoragePath, file.buffer);
    // Always store key with forward slashes so URLs are valid on all platforms
    return { Key: localStoragePath.replace(/\\/g, '/') };
  }

  // ========= Generate public signed URL =========
  public makeUrlPublic(key: string) {
    const command = new GetObjectCommand({
      Bucket: this.configService.get('AWS_BUCKET_NAME'),
      Key: key,
    });
    return getSignedUrl(this.s3Client, command, { expiresIn: 3600 });
  }

  // ========= View image from local =========
  public localView(key: string, res: any) {
    // Normalize key: replace backslashes with forward slashes
    const normalizedKey = key.replace(/\\/g, '/');
    // Use process.cwd() (always the project root) instead of __dirname
    // which varies between ts-node (src/upload) and compiled dist (dist/upload)
    const filePath = path.join(process.cwd(), normalizedKey);

    if (fs.existsSync(filePath)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(filePath);
    }
    return res.json({ data: 'file not found' });
  }

  // ========= Delete file =========
  public async deleteFile(key: string): Promise<void> {
    if (this.configService.get('DISABLE_LOCAL_STORAGE') === 'true') {
      const command = new DeleteObjectCommand({
        Bucket: this.configService.get('AWS_BUCKET_NAME'),
        Key: key,
      });

      try {
        await this.s3Client.send(command);
      } catch (e) {
        this.logger.error('S3 delete failed', e);
        throw new InternalServerErrorException('File deletion failed');
      }
    } else {
      const normalizedKey = key.replace(/\\/g, '/');
      const filePath = path.join(process.cwd(), normalizedKey);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  }
}
