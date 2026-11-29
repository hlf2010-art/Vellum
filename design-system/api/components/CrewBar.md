<!-- Generated from components/index.d.ts by scripts/build_api.py. -->
# CrewBar

The crew hub in the top bar: the four crew plates, a ring only on a member that is doing something, and a chevron that opens Crew settings.

`Vellum.CrewBar` · Crew

## Use

```jsx
<Vellum.Root><Vellum.CrewBar /></Vellum.Root>
```

## Props (CrewBarProps)

| prop | type | note |
| --- | --- | --- |
| `seats` | `Partial<Record<CrewMember, 'free' \| 'working' \| 'ready'>>` | free: plate only. working: a ring that fills by step. ready: a closed ring until seen. |
| `progress` | `Partial<Record<CrewMember, number>>` | 0–1 per working member. |
| `live` | `boolean` | Default true. false shows the model label in words ("Offline"). |
| `model` | `string` | Engine name for the tooltip, e.g. "This Mac · Qwen 9B". |
| `left` | `number` | Hosted deep checks left: pass only when under 20%; draws a small amber ring and the count. Local engines never get one. |
| `limit` | `number` |  |
| `quiet` | `boolean` |  |
| `lang` | `'en' \| 'zh'` |  |

## More

Long-form usage: `components/CrewBar/README.md`.
