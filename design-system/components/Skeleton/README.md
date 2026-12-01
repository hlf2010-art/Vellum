The shape of content on its way: soft blocks with a slow shimmer (static under reduced motion).

- `card` gives a whole card. Otherwise set `width`/`height`.
- **Only where content is really pending:** a link preview, a picture, a card the crew is still writing. Never a whole-canvas skeleton.
- The box has its final size and its quiet fill shows at once. The shimmer starts only after 300ms (built in) and stops the moment the content is in. The content fades in over 200ms; a cached picture just appears.
- For crew work on an existing card, use `Card state="loading"` instead.
