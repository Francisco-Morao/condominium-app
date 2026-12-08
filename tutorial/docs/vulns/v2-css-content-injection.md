# V2 — CSS Content Injection

Chat messages allow `<span style="...">` for urgent highlighting. The HTML
structure is parsed safely by `sanitize-html`, but the *value* of the
`style` attribute goes through a hand-rolled filter:

```js title="src/utility/faultProcessor.js"
--8<-- "src/utility/faultProcessor.js:16:34"
```

The filter strips `url()`/`attr()` calls, then keeps only whitelisted
declarations, then strips CSS comments — in that order. Because comment
stripping runs **last**, a payload like `u/**/rl(...)` has no literal `url(`
when step 1 runs, passes the whitelist in step 2 untouched, and only then
gets its comment removed by step 3 — silently reassembling into a working
`url(...)`.

Only `color`, `font-weight`, `text-decoration`, `background-image` are
whitelisted; `content` is not, so the `attr()`-on-`content` variant used in
some real-world incidents can't work here regardless of the comment trick.

## Try it

See [`exploits/v2-css-content-injection.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v2-css-content-injection.md)
for the payload and how to confirm it fired even though the app's CSP blocks
the resulting cross-origin image request.

## The fix

Strip CSS comments **first**, before the function- and property-whitelist
steps — so there is no comment left to hide a function call from either
filter.
