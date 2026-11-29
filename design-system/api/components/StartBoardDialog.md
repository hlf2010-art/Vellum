<!-- Generated from components/index.d.ts by scripts/build_api.py. -->
# StartBoardDialog

Start a board: cut to what starting needs (PR 101).

`Vellum.StartBoardDialog` · Actions

## Use

```jsx
<Vellum.Root><Vellum.StartBoardDialog /></Vellum.Root>
```

## Props (StartBoardDialogProps)

| prop | type | note |
| --- | --- | --- |
| `value` | `string` | product \| video \| ai \| blank |
| `brief` | `string` |  |
| `constraints` | `boolean` | Show the constraints field open (it is folded behind "+ Constraints" otherwise, and hidden on Blank). |
| `onClose` | `() => void` |  |
| `lang` | `'en' \| 'zh'` |  |

## More

Long-form usage: `components/StartBoardDialog/README.md`.
