/**
 * Shared UI primitives for the staff console and platform admin.
 *
 * Import from here: `import { Button, Card, Panel, Banner } from '@/components/ui'`.
 *
 * These exist so a screen never writes a hex code or decides its own padding. Every
 * value comes from the tokens in globals.css, which are recorded in design.md.
 *
 * They are deliberately NOT used on the customer menu: that surface belongs to each
 * business (FR-007) and uses its own published colours. See design.md -> Visual design
 * for why one component set cannot serve both.
 */

export { Button } from './button';
export type { ButtonProps } from './button';

export { Field, Input, Select, Textarea } from './field';
export type { FieldProps, InputProps, SelectProps, TextareaProps } from './field';

export { Card, Panel, SectionHeader } from './card';
export type { CardProps, PanelProps, SectionHeaderProps } from './card';

export { Badge, Banner, EmptyState } from './badge';
export type { BadgeProps, BannerProps, EmptyStateProps } from './badge';
