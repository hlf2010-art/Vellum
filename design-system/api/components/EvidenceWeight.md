<!-- Generated from components/index.d.ts by scripts/build_api.py. -->
# EvidenceWeight

The source label: how much a card can carry, shown as one pill.

`Vellum.EvidenceWeight` · Lineage

## Use

```jsx
<Vellum.Root><Vellum.EvidenceWeight /></Vellum.Root>
```

## Props (EvidenceWeightProps)

| prop | type | note |
| --- | --- | --- |
| `weight` | `Weight` |  |
| `suggested` | `boolean` | Scout's suggestion, not yet kept: dashed ring, Scout's mark, the word with a question mark. |
| `lang` | `'en' \| 'zh'` | UI language for the word: Observed 实测, Reported 转述, Estimate 估算, Proposal 设想, Illustration 示意. |
| `onClick` | `() => void` | Makes it a button that opens the label menu. |

## More

Long-form usage: `components/EvidenceWeight/README.md`.
