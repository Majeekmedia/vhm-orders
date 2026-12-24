'use client';

/**
 * Branding editor (FR-007, FR-008).
 *
 * Three deliberate choices:
 *
 * 1. **Live preview.** Colours are hard to judge as hex codes. The preview updates
 *    as the owner types, so they choose by looking rather than by imagining.
 *
 * 2. **Errors are inline and linked.** Per the UX rules: each invalid field gets a
 *    message below it connected by `aria-describedby`, and a summary at the top takes
 *    focus after a failed submit so a keyboard or screen-reader user is not left
 *    hunting for what went wrong.
 *
 * 3. **Save and publish are separate buttons with separate promises.** Save says
 *    "customers still see the published version". Publish says "customers now see
 *    this". Conflating them would make the risky action the default one.
 */

import { useActionState, useMemo, useState } from 'react';
import {
  ABOUT_TEXT_MAX,
  DEFAULT_BRANDING,
  LAYOUT_LABELS,
  MAX_COVER_IMAGES,
  MAX_SOCIAL_LINKS,
  MENU_LAYOUTS,
  OPENING_HOURS_MAX,
  contrastRatio,
  isSafeLogoUrl,
  isSafeSocialUrl,
  type BrandingDraft,
  type MenuLayout,
} from '@/lib/branding';
import { publishAction, saveDraftAction, type BrandingFormState } from './actions';

const initialState: BrandingFormState = { status: 'idle', message: null, errors: {} };

interface BrandingEditorProps {
  readonly businessName: string;
  readonly businessSlug: string;
  readonly initialDraft: BrandingDraft;
  /** Null when nothing has ever been published. */
  readonly published: BrandingDraft | null;
  readonly themeVersion: number;
}

export function BrandingEditor({
  businessName,
  businessSlug,
  initialDraft,
  published,
  themeVersion,
}: BrandingEditorProps) {
  const [saveState, save, saving] = useActionState(saveDraftAction, initialState);
  const [publishState, publish, publishing] = useActionState(publishAction, initialState);

  const [draft, setDraft] = useState<BrandingDraft>(initialDraft);

  const update = <K extends keyof BrandingDraft>(key: K, value: BrandingDraft[K]) =>
    setDraft((previous) => ({ ...previous, [key]: value }));

  /*
   * The textarea edits a list, but a draft stores a cover plus extra slides. Combining
   * them for display keeps one obvious source: line 1 is the main photo, everything
   * after is a slide. Splitting back happens in the onChange and in lib/branding.ts.
   */
  const coverValue = [draft.coverImageUrl, ...draft.coverImageUrls]
    .filter((url): url is string => typeof url === 'string' && url !== '')
    .join('\n');

  /*
   * Only preview URLs that would survive validation, so a half-typed address does not
   * flash a broken image at the owner as they type.
   */
  const coverPreview = [draft.coverImageUrl, ...draft.coverImageUrls]
    .filter((url): url is string => typeof url === 'string' && isSafeLogoUrl(url))
    .slice(0, MAX_COVER_IMAGES);

  /** Writes a photo list back into the draft's cover-plus-slides shape. */
  const setCoverList = (raw: readonly string[]) => {
    const cleaned = raw.map((entry) => entry.trim()).filter((entry) => entry !== '');
    setDraft((previous) => ({
      ...previous,
      coverImageUrl: cleaned[0] ?? null,
      coverImageUrls: cleaned.slice(1),
    }));
  };

  // Client-side contrast warning so the owner sees the problem while choosing,
  // not after submitting. The server check is still the authority.
  const contrast = useMemo(
    () => contrastRatio(draft.secondaryColor, draft.primaryColor),
    [draft.secondaryColor, draft.primaryColor],
  );
  const contrastWarning = draft.tagline !== '' && contrast < 3;

  // The most recent action result wins. Both actions write to the same fields, so
  // showing a stale "saved" under a fresh error would be misleading.
  const state = publishState.status !== 'idle' ? publishState : saveState;
  const hasErrors = Object.keys(state.errors).length > 0;

  const changedFromPublished =
    published !== null &&
    (published.primaryColor !== draft.primaryColor ||
      published.secondaryColor !== draft.secondaryColor ||
      published.tagline !== draft.tagline ||
      published.logoUrl !== draft.logoUrl ||
      published.menuLayout !== draft.menuLayout ||
      published.coverImageUrl !== draft.coverImageUrl ||
      // Arrays: compare by content, not identity, or every render looks dirty.
      published.coverImageUrls.join('|') !== draft.coverImageUrls.join('|') ||
      published.aboutText !== draft.aboutText ||
      published.openingHours !== draft.openingHours ||
      published.contactPhone !== draft.contactPhone ||
      published.socialLinks.join('|') !== draft.socialLinks.join('|'));

  return (
    <div style={{ display: 'grid', gap: '2rem', gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Preview draft={draft} businessName={businessName} />

      {hasErrors && (
        // Focusable so a failed submit can move focus here; each item links to its
        // field. Visual-only summaries strand screen-reader users.
        <div
          role="alert"
          tabIndex={-1}
          id="error-summary"
          style={{
            padding: '0.875rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            color: '#991b1b',
            fontSize: '0.875rem',
          }}
        >
          <strong style={{ display: 'block', marginBottom: '0.375rem' }}>
            There is a problem
          </strong>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            {Object.entries(state.errors).map(([field, message]) => (
              <li key={field}>
                <a href={`#${field}`} style={{ color: '#991b1b' }}>
                  {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form action={save} style={{ display: 'grid', gap: '1.25rem' }}>
        <Field
          id="primaryColor"
          label="Primary colour"
          hint="The header background on your customer site."
          error={state.errors['primaryColor']}
        >
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type="color"
              aria-label="Pick primary colour"
              value={draft.primaryColor}
              onChange={(event) => update('primaryColor', event.target.value)}
              style={{ width: 44, height: 40, padding: 2, border: '1px solid #cbd5e1', borderRadius: 6 }}
            />
            <input
              id="primaryColor"
              name="primaryColor"
              value={draft.primaryColor}
              onChange={(event) => update('primaryColor', event.target.value)}
              aria-describedby={
                state.errors['primaryColor'] ? 'primaryColor-error' : 'primaryColor-hint'
              }
              aria-invalid={state.errors['primaryColor'] ? true : undefined}
              style={inputStyle(Boolean(state.errors['primaryColor']))}
            />
          </div>
        </Field>

        <Field
          id="secondaryColor"
          label="Secondary colour"
          hint="Used for text on the header, including your tagline."
          error={state.errors['secondaryColor']}
        >
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type="color"
              aria-label="Pick secondary colour"
              value={draft.secondaryColor}
              onChange={(event) => update('secondaryColor', event.target.value)}
              style={{ width: 44, height: 40, padding: 2, border: '1px solid #cbd5e1', borderRadius: 6 }}
            />
            <input
              id="secondaryColor"
              name="secondaryColor"
              value={draft.secondaryColor}
              onChange={(event) => update('secondaryColor', event.target.value)}
              aria-describedby={
                state.errors['secondaryColor'] ? 'secondaryColor-error' : 'secondaryColor-hint'
              }
              aria-invalid={state.errors['secondaryColor'] ? true : undefined}
              style={inputStyle(Boolean(state.errors['secondaryColor']))}
            />
          </div>
          {contrastWarning && !state.errors['secondaryColor'] && (
            <p style={{ margin: '0.375rem 0 0', fontSize: '0.8125rem', color: '#b45309' }}>
              Contrast is {contrast.toFixed(1)}:1. Your tagline may be hard to read.
            </p>
          )}
        </Field>

        <Field
          id="tagline"
          label="Tagline"
          hint="Optional. One short line under your business name."
          error={state.errors['tagline']}
        >
          <input
            id="tagline"
            name="tagline"
            value={draft.tagline}
            maxLength={120}
            placeholder="Fresh from the grill, every day"
            onChange={(event) => update('tagline', event.target.value)}
            aria-describedby={state.errors['tagline'] ? 'tagline-error' : 'tagline-hint'}
            aria-invalid={state.errors['tagline'] ? true : undefined}
            style={inputStyle(Boolean(state.errors['tagline']))}
          />
          <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
            {draft.tagline.length}/120
          </p>
        </Field>

        <Field
          id="logoUrl"
          label="Logo address"
          hint="An https:// link to a square image, or leave blank for no logo."
          error={state.errors['logoUrl']}
        >
          {/*
            `type="text"`, not `type="url"`. The server accepts a root-relative path
            such as `/logo.png` as well as an https URL, and `type="url"` makes the
            browser reject the relative form before it is ever submitted — a field
            that refuses a value the server allows is a bug that only shows up in a
            browser, never in a test.
          */}
          <input
            id="logoUrl"
            name="logoUrl"
            type="text"
            inputMode="url"
            value={draft.logoUrl ?? ''}
            placeholder="https://example.com/logo.png"
            onChange={(event) => update('logoUrl', event.target.value === '' ? null : event.target.value)}
            aria-describedby={state.errors['logoUrl'] ? 'logoUrl-error' : 'logoUrl-hint'}
            aria-invalid={state.errors['logoUrl'] ? true : undefined}
            style={inputStyle(Boolean(state.errors['logoUrl']))}
          />
        </Field>

        {/*
          Hero photos - FR-007 names the cover image as part of the theme, and until now
          there was no way for an owner to set one. A textarea of one URL per line is the
          honest control: there is no upload widget yet (recorded as an M2 gap), so the
          field takes links rather than pretending to accept a file.
        */}
        <Field
          id="coverImageUrls"
          label="Hero photos"
          hint={`One address per line, up to ${MAX_COVER_IMAGES}. The first is the main photo behind your name; the rest become slides. Leave blank for a plain coloured header.`}
          error={state.errors['coverImageUrls']}
        >
          <textarea
            id="coverImageUrls"
            name="coverImageUrls"
            rows={3}
            value={coverValue}
            placeholder={'https://example.com/dining-room.jpg\nhttps://example.com/signature-dish.jpg'}
            onChange={(event) => setCoverList(event.target.value.split(/\r?\n/))}
            aria-describedby={
              state.errors['coverImageUrls'] ? 'coverImageUrls-error' : 'coverImageUrls-hint'
            }
            aria-invalid={state.errors['coverImageUrls'] ? true : undefined}
            style={{
              ...inputStyle(Boolean(state.errors['coverImageUrls'])),
              fontFamily: 'ui-monospace, monospace',
              fontSize: '0.8125rem',
              resize: 'vertical',
            }}
          />
        </Field>

        {/* A live thumbnail row, so a broken address is obvious before publishing. */}
        {coverPreview.length > 0 && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {coverPreview.map((url, index) => (
              <figure
                key={`${url}-${index}`}
                style={{ margin: 0, display: 'grid', gap: '0.25rem', width: '7.5rem' }}
              >
                <img
                  src={url}
                  alt={index === 0 ? 'Hero photo preview' : `Slide ${index + 1} preview`}
                  width={120}
                  height={80}
                  loading="lazy"
                  style={{
                    width: '100%',
                    height: '4.5rem',
                    objectFit: 'cover',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    background: '#f1f5f9',
                  }}
                />
                <figcaption style={{ fontSize: '0.6875rem', color: '#64748b' }}>
                  {index === 0 ? 'Main photo' : `Slide ${index + 1}`}
                </figcaption>
              </figure>
            ))}
          </div>
        )}

        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
            Menu layout
          </legend>
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {MENU_LAYOUTS.map((layout) => (
              <label
                key={layout}
                style={{
                  display: 'flex',
                  gap: '0.625rem',
                  alignItems: 'flex-start',
                  padding: '0.625rem 0.75rem',
                  border: `1px solid ${draft.menuLayout === layout ? '#2563eb' : '#e2e8f0'}`,
                  borderRadius: 8,
                  background: draft.menuLayout === layout ? '#eff6ff' : '#ffffff',
                  cursor: 'pointer',
                  fontSize: '0.875rem',
                }}
              >
                <input
                  type="radio"
                  name="menuLayout"
                  value={layout}
                  checked={draft.menuLayout === layout}
                  onChange={() => update('menuLayout', layout as MenuLayout)}
                  style={{ marginTop: 2 }}
                />
                <span>{LAYOUT_LABELS[layout]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/*
          FR-007: about text, opening hours, contact phone and social links. Grouped in
          their own fieldset because they are the customer-facing *information* half of
          the theme, not the visual half above. All four are optional.
        */}
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gap: '1.25rem' }}>
          <legend style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
            Business details
          </legend>

          <Field
            id="aboutText"
            label="About"
            hint={`A short description shown on your customer site. Up to ${ABOUT_TEXT_MAX} characters.`}
            error={state.errors['aboutText']}
          >
            <textarea
              id="aboutText"
              name="aboutText"
              rows={3}
              maxLength={ABOUT_TEXT_MAX}
              value={draft.aboutText}
              placeholder="A family kitchen serving Lagos since 1998."
              onChange={(event) => update('aboutText', event.target.value)}
              aria-describedby={state.errors['aboutText'] ? 'aboutText-error' : 'aboutText-hint'}
              aria-invalid={state.errors['aboutText'] ? true : undefined}
              style={{ ...inputStyle(Boolean(state.errors['aboutText'])), resize: 'vertical' }}
            />
            <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
              {draft.aboutText.length}/{ABOUT_TEXT_MAX}
            </p>
          </Field>

          <Field
            id="openingHours"
            label="Opening hours"
            hint={`Shown on your customer site. Free text, up to ${OPENING_HOURS_MAX} characters.`}
            error={state.errors['openingHours']}
          >
            <textarea
              id="openingHours"
              name="openingHours"
              rows={2}
              maxLength={OPENING_HOURS_MAX}
              value={draft.openingHours}
              placeholder={'Mon-Thu 9am-10pm\nFri-Sun 9am-11pm'}
              onChange={(event) => update('openingHours', event.target.value)}
              aria-describedby={
                state.errors['openingHours'] ? 'openingHours-error' : 'openingHours-hint'
              }
              aria-invalid={state.errors['openingHours'] ? true : undefined}
              style={{ ...inputStyle(Boolean(state.errors['openingHours'])), resize: 'vertical' }}
            />
          </Field>

          <Field
            id="contactPhone"
            label="Contact phone"
            hint="Optional. A number customers can call. Leave blank to hide it."
            error={state.errors['contactPhone']}
          >
            <input
              id="contactPhone"
              name="contactPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={draft.contactPhone ?? ''}
              placeholder="0803 123 4567"
              onChange={(event) =>
                update('contactPhone', event.target.value === '' ? null : event.target.value)
              }
              aria-describedby={
                state.errors['contactPhone'] ? 'contactPhone-error' : 'contactPhone-hint'
              }
              aria-invalid={state.errors['contactPhone'] ? true : undefined}
              style={inputStyle(Boolean(state.errors['contactPhone']))}
            />
          </Field>

          <Field
            id="socialLinks"
            label="Social links"
            hint={`One https:// address per line, up to ${MAX_SOCIAL_LINKS}. Leave blank to hide.`}
            error={state.errors['socialLinks']}
          >
            <textarea
              id="socialLinks"
              name="socialLinks"
              rows={2}
              value={draft.socialLinks.join('\n')}
              placeholder={'https://instagram.com/zema\nhttps://x.com/zema'}
              onChange={(event) =>
                update(
                  'socialLinks',
                  event.target.value
                    .split(/\r?\n/)
                    .map((entry) => entry.trim())
                    .filter((entry) => entry !== ''),
                )
              }
              aria-describedby={state.errors['socialLinks'] ? 'socialLinks-error' : 'socialLinks-hint'}
              aria-invalid={state.errors['socialLinks'] ? true : undefined}
              style={{
                ...inputStyle(Boolean(state.errors['socialLinks'])),
                fontFamily: 'ui-monospace, monospace',
                fontSize: '0.8125rem',
                resize: 'vertical',
              }}
            />
            {draft.socialLinks.length > 0 && (
              <p style={{ margin: '0.375rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                {draft.socialLinks.filter((link) => isSafeSocialUrl(link)).length} link(s)
                ready to publish.
              </p>
            )}
          </Field>
        </fieldset>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <SubmitButton pending={saving} variant="secondary">
            {saving ? 'Saving…' : 'Save draft'}
          </SubmitButton>
          <SubmitButton pending={publishing} variant="primary" formAction={publish}>
            {publishing ? 'Publishing…' : 'Publish'}
          </SubmitButton>
        </div>

        {state.message !== null && (
          <p
            role="status"
            style={{
              margin: 0,
              padding: '0.75rem 1rem',
              borderRadius: 8,
              fontSize: '0.875rem',
              background:
                state.status === 'error'
                  ? '#fef2f2'
                  : state.status === 'published'
                    ? '#f0fdf4'
                    : '#eff6ff',
              border: `1px solid ${
                state.status === 'error'
                  ? '#fecaca'
                  : state.status === 'published'
                    ? '#bbf7d0'
                    : '#bfdbfe'
              }`,
              color:
                state.status === 'error'
                  ? '#991b1b'
                  : state.status === 'published'
                    ? '#166534'
                    : '#1e40af',
            }}
          >
            {state.message}
          </p>
        )}
      </form>

      <section style={{ fontSize: '0.8125rem', color: '#475569' }}>
        <h2 style={{ fontSize: '0.9375rem', color: '#0f172a', margin: '0 0 0.5rem' }}>
          What customers see right now
        </h2>
        {published === null ? (
          <p style={{ margin: 0 }}>
            Nothing has been published yet, so customers see the default VHM theme.
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            <li>
              Colours{' '}
              <span
                style={{
                  display: 'inline-block',
                  width: 12,
                  height: 12,
                  borderRadius: 3,
                  background: published.primaryColor,
                  border: '1px solid #cbd5e1',
                  verticalAlign: 'middle',
                }}
              />{' '}
              <span
                style={{
                  display: 'inline-block',
                  width: 12,
                  height: 12,
                  borderRadius: 3,
                  background: published.secondaryColor,
                  border: '1px solid #cbd5e1',
                  verticalAlign: 'middle',
                }}
              />
            </li>
            <li>Tagline: {published.tagline === '' ? '(none)' : published.tagline}</li>
            <li>Layout: {published.menuLayout}</li>
            <li>About: {published.aboutText === '' ? '(none)' : 'set'}</li>
            <li>Opening hours: {published.openingHours === '' ? '(none)' : 'set'}</li>
            <li>Contact phone: {published.contactPhone ?? '(none)'}</li>
            <li>Social links: {published.socialLinks.length}</li>
            <li>Theme version: {themeVersion}</li>
          </ul>
        )}
        {changedFromPublished && (
          <p style={{ margin: '0.625rem 0 0', color: '#b45309', fontWeight: 600 }}>
            You have unpublished changes. Customers still see the version above.
          </p>
        )}
        <p style={{ margin: '0.625rem 0 0' }}>
          Customer site:{' '}
          <a href={`/${businessSlug}`} style={{ color: '#1d4ed8' }}>
            /{businessSlug}
          </a>
        </p>
      </section>
    </div>
  );
}

function inputStyle(invalid: boolean): React.CSSProperties {
  return {
    padding: '0.625rem 0.75rem',
    border: `1px solid ${invalid ? '#dc2626' : '#cbd5e1'}`,
    borderRadius: 6,
    fontSize: '0.9375rem',
    width: '100%',
    fontFamily: 'inherit',
  };
}

interface FieldProps {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly error: string | undefined;
  readonly children: React.ReactNode;
}

function Field({ id, label, hint, error, children }: FieldProps) {
  return (
    <div style={{ display: 'grid', gap: '0.375rem' }}>
      <label htmlFor={id} style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        {label}
      </label>
      {children}
      {/* The hint and the error are separate nodes so a screen reader reads the
          hint while typing and the error after a failed submit, never both at once. */}
      {error === undefined ? (
        <p id={`${id}-hint`} style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>
          {hint}
        </p>
      ) : (
        <p id={`${id}-error`} style={{ margin: 0, fontSize: '0.8125rem', color: '#dc2626' }}>
          {error}
        </p>
      )}
    </div>
  );
}

function SubmitButton({
  children,
  variant,
  formAction,
  pending,
}: {
  children: React.ReactNode;
  variant: 'primary' | 'secondary';
  formAction?: (formData: FormData) => void;
  pending: boolean;
}) {
  return (
    <button
      type="submit"
      formAction={formAction}
      disabled={pending}
      style={{
        padding: '0.6875rem 1.125rem',
        borderRadius: 6,
        fontSize: '0.9375rem',
        fontWeight: 600,
        cursor: pending ? 'not-allowed' : 'pointer',
        border: variant === 'primary' ? 'none' : '1px solid #cbd5e1',
        background: variant === 'primary' ? '#2563eb' : '#ffffff',
        color: variant === 'primary' ? '#ffffff' : '#0f172a',
      }}
    >
      {children}
    </button>
  );
}

/**
 * The live preview.
 *
 * Rendered with inline styles computed from the draft, which mirrors how the real
 * storefront applies the theme. It is deliberately not an iframe: an iframe of the
 * real site would be blocked by the auth cookie and would show the *published*
 * theme, which is the wrong thing to preview.
 */
function Preview({ draft, businessName }: { draft: BrandingDraft; businessName: string }) {
  return (
    <section aria-label="Preview of your customer site">
      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        Preview
      </p>
      <div
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          overflow: 'hidden',
          background: '#f8fafc',
        }}
      >
        <div
          style={{
            background: draft.primaryColor,
            color: '#ffffff',
            padding: '1.25rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.875rem',
          }}
        >
          {draft.logoUrl !== null && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={draft.logoUrl}
              alt=""
              width={44}
              height={44}
              style={{ borderRadius: 8, objectFit: 'cover', background: '#ffffff' }}
            />
          )}
          <div>
            <p style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700 }}>{businessName}</p>
            {draft.tagline !== '' && (
              <p style={{ margin: '0.1875rem 0 0', fontSize: '0.875rem', color: draft.secondaryColor }}>
                {draft.tagline}
              </p>
            )}
          </div>
        </div>

        <div style={{ padding: '1rem' }}>
          {/*
            Mirror the three FR-008 layouts: the grid is a 3-column set of photo tiles,
            the list is TEXT ONLY (no photo - the default, for menus without pictures),
            and the gallery is one large photo card after another. The preview is what
            tells the owner the difference before they publish.
          */}
          <div
            style={{
              display: 'grid',
              gap: '0.5rem',
              gridTemplateColumns:
                draft.menuLayout === 'grid' ? 'repeat(3, 1fr)' : '1fr',
            }}
          >
            {Array.from({ length: draft.menuLayout === 'grid' ? 6 : 3 }).map((_, index) => (
              <div
                key={index}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  padding: draft.menuLayout === 'list' ? '0.5rem 0.75rem' : '0.75rem',
                  height: draft.menuLayout === 'gallery' ? 96 : undefined,
                  display: draft.menuLayout === 'gallery' ? 'grid' : undefined,
                  gridTemplateColumns: draft.menuLayout === 'gallery' ? '5.5rem 1fr' : undefined,
                  gap: draft.menuLayout === 'gallery' ? '0.625rem' : undefined,
                  alignItems: draft.menuLayout === 'gallery' ? 'center' : undefined,
                }}
              >
                {draft.menuLayout === 'list' ? (
                  /* Text-only preview: a name line with the price opposite, then a description line. */
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ height: 8, background: draft.primaryColor, opacity: 0.55, borderRadius: 3, width: '55%' }} />
                      <div style={{ height: 8, background: draft.primaryColor, opacity: 0.55, borderRadius: 3, width: '16%' }} />
                    </div>
                    <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, width: '85%' }} />
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        background: draft.primaryColor,
                        opacity: 0.15,
                        borderRadius: 4,
                        height: draft.menuLayout === 'gallery' ? '100%' : 34,
                        width: '100%',
                        marginBottom: draft.menuLayout === 'gallery' ? 0 : 8,
                      }}
                    />
                    {draft.menuLayout !== 'gallery' && (
                      <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, width: '80%' }} />
                    )}
                    {draft.menuLayout === 'gallery' && (
                      <div style={{ display: 'grid', gap: 6 }}>
                        <div style={{ height: 8, background: draft.primaryColor, opacity: 0.5, borderRadius: 3, width: '70%' }} />
                        <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, width: '90%' }} />
                        <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, width: '40%' }} />
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        {(draft.aboutText !== '' ||
          draft.openingHours !== '' ||
          draft.contactPhone !== null ||
          draft.socialLinks.length > 0) && (
          <div
            style={{
              padding: '0.875rem 1.25rem',
              borderTop: '1px solid #e2e8f0',
              display: 'grid',
              gap: '0.5rem',
              fontSize: '0.8125rem',
              color: draft.secondaryColor,
            }}
          >
            {draft.aboutText !== '' && (
              <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{draft.aboutText}</p>
            )}
            {draft.openingHours !== '' && (
              <p style={{ margin: 0, whiteSpace: 'pre-line' }}>
                <strong>Hours:</strong> {draft.openingHours}
              </p>
            )}
            {draft.contactPhone !== null && (
              <p style={{ margin: 0 }}>
                <strong>Phone:</strong> {draft.contactPhone}
              </p>
            )}
            {draft.socialLinks.length > 0 && (
              <p style={{ margin: 0, wordBreak: 'break-all' }}>
                {draft.socialLinks.filter((link) => isSafeSocialUrl(link)).join(' / ')}
              </p>
            )}
          </div>
        )}

        <div
          style={{
            padding: '0.875rem 1.25rem',
            borderTop: '1px solid #e2e8f0',
            fontSize: '0.75rem',
            color: draft.secondaryColor,
          }}
        >
          Powered by <strong>Village Headmaster</strong>
        </div>
      </div>
    </section>
  );
}
