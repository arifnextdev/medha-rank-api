import { SetMetadata } from '@nestjs/common';

export const OWNER_OF_KEY = 'owner_of';
export interface OwnerOfMetadata {
  resource: string;
  column: string;
}
export const OwnerOf = (resource: string, column = 'userId') =>
  SetMetadata(OWNER_OF_KEY, { resource, column } as OwnerOfMetadata);
