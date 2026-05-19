import { z } from 'zod';

const bdPhone = z
  .string()
  .regex(/^01[3-9]\d{8}$/, 'Invalid Bangladesh phone number (format: 01XXXXXXXXX)');

export const SendPhoneOtpSchema = z.object({
  phone: bdPhone,
});

export const VerifyPhoneOtpSchema = z.object({
  phone: bdPhone,
  otp: z.string().length(6, 'OTP must be 6 digits').regex(/^\d+$/, 'OTP must be numeric'),
});

export type SendPhoneOtpDto = z.infer<typeof SendPhoneOtpSchema>;
export type VerifyPhoneOtpDto = z.infer<typeof VerifyPhoneOtpSchema>;
