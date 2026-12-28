/**
 * The one-sentence difference between a VENUE and a STATION.
 *
 * ## Why this exists (owner confusion, 2026-12-28)
 *
 * The owner could not tell the two apart: "what makes a venue, what makes a station".
 * They are two different axes that happen to share a name in real life - Dora's compound
 * has a bar building and a restaurant building, and the kitchen that cooks the restaurant
 * food is a station, not a third building. Nothing in the console said so, and the same
 * word ("Bar") can appear as BOTH a venue and a station without any explanation.
 *
 * So this line is shown at the top of the Venues screen and the Stations screen: the two
 * places a person is choosing between the two words. It is deliberately one sentence and
 * two short examples, not a help page - a manager should not need documentation to put
 * their business in.
 *
 * `emphasise` picks which half leads, so the page being read comes first.
 */

const VENUE_PART = (
  <>
    <strong style={{ color: 'var(--color-text)' }}>A venue is a place a guest scans</strong>{' '}
    - a bar, a restaurant, a court.
  </>
);

const STATION_PART = (
  <>
    <strong style={{ color: 'var(--color-text)' }}>A station is where the food or drink is made</strong>{' '}
    - Bar, Kitchen. A station is not inside a venue: one venue can serve dishes made at
    several stations.
  </>
);

export function VenueStationExplainer({ emphasise }: { emphasise: 'venue' | 'station' }) {
  return (
    <p
      style={{
        margin: '0 0 1.25rem',
        padding: '0.75rem 1rem',
        border: '1px solid var(--color-border)',
        borderLeft: '3px solid var(--color-accent)',
        borderRadius: 8,
        background: 'var(--color-surface-tint)',
        fontSize: '0.875rem',
        lineHeight: 1.55,
        color: 'var(--color-text-muted)',
      }}
    >
      {emphasise === 'venue' ? (
        <>
          {VENUE_PART} {STATION_PART}
        </>
      ) : (
        <>
          {STATION_PART} {VENUE_PART}
        </>
      )}
    </p>
  );
}
