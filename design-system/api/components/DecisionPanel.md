<!-- Generated from components/index.d.ts by scripts/build_api.py. -->
# DecisionPanel

Every decision on the board in one place: what you chose, why, what it rests on, what would reopen it, what you set aside, and what has turned up since.

`Vellum.DecisionPanel` · Board

## Use

```jsx
<Vellum.Root><Vellum.DecisionPanel /></Vellum.Root>
```

## Props (DecisionPanelProps)

| prop | type | note |
| --- | --- | --- |
| `state` | `'calm' \| 'countered'` | calm: nothing new. countered: status word, New since you decided, the crew's re-check, Reopen the choice · Still holds. |
| `lang` | `'en' \| 'zh'` |  |

## More

Long-form usage: `components/DecisionPanel/README.md`.
