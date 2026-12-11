# Optimisation log — VHM Orders

> Raw, in-the-moment friction capture. Write entries **while building**, not
> afterwards — the detail is gone a day later.
>
> A lesson is only learned when something changed. Promote durable lessons to
> `ai-dev-system/doctrine/LESSONS.md`; keep the project-specific detail here.

## Entry format

```
### YYYY-MM-DD · <short title>
Type:     friction | false-positive | false-negative | improvement | decision
Area:     gate G? / skill <name> / template <file> / CLI / docs
Observed: what actually happened
Cost:     roughly how much time or confusion
Fix:      what we changed (or propose)
Measure:  how we will know it improved
```

## What to log

Log **friction only** — not "it worked fine".

- cost more than ~15 minutes to work around
- made you guess at what the system wanted
- a gate flagged something that felt wrong (false positive)
- a gate missed something it should have caught (false negative)
- required editing a template or skill to proceed

## Entries

