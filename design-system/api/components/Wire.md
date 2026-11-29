<!-- Generated from components/index.d.ts by scripts/build_api.py. -->
# Wire

How two cards relate, and how a card connects to the direction it came from.

`Vellum.Wire` · Board

## Use

```jsx
<Vellum.Root><Vellum.Wire /></Vellum.Root>
```

## Props (WireProps)

| prop | type | note |
| --- | --- | --- |
| `from` | `[number, number]` |  |
| `to` | `[number, number]` |  |
| `rel` | `'related' \| 'supports' \| 'counters' \| 'refines'` | A relation: related (neutral), supports (green), counters (red, dashed), refines (blue). One per card pair. |
| `lineage` | `Lineage` |  |
| `state` | `'hover' \| 'reference' \| 'stale'` |  |
| `width` | `number` |  |
| `height` | `number` |  |
| `absolute` | `boolean` |  |

## More

Long-form usage: `components/Wire/README.md`.
