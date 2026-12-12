// Blood Bank Provenance System
// frontend/src/lib/utils.ts
// cn(): join Tailwind classes, later ones win (used by the shadcn-style
// components from Motion Primitives and Watermelon UI).
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
