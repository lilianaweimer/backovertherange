# Rules for working on Back Over the Range

These rules apply to anyone changing this repository, people and AI helpers alike. The guiding rule:
**a human is reading this code.**

## Code

- **Readable names.** In JavaScript and Python, write `place`, `entry`, `guide`, or `event`, not
  `p`, `e`, `g`, or `x`. A plain `i` loop index is fine.
- **Always use braces on `if`.** No single-line `if` statements; use a block.
- **Fix old code as you touch it.** Some older code still has short names and single-line `if`s. If
  a PR changes a file, it also fixes those in that file. There is no separate cleanup PR.
- **Don't repeat yourself.** Anything used more than once becomes a shared function or CSS class. A
  true one-off can stay inline.
- **Words stay out of code.** Text a reader sees and Lili might want to change goes in
  `content/*.md` or `data/*.yml`, never hard-coded in `site/app.js`, `site/index.html`, or
  `scripts/`.
- **No emoji on the site.** Decoration is the GeoCities GIFs in `site/images/` or plain text.
- **Works on phone and desktop.** Check both for every change to how the site looks.
- **Don't hard-code the region.** The site starts in the American West but may grow beyond it.

## Writing

- **Oxford commas everywhere:** site text, comments, commit messages, and PRs.
- **Document every new data field or how-to** in the README and on the Notion planning page, in
  detail, with sample code blocks.

## Before opening a PR

Run the same checks GitHub runs (use `python3`; `python` is 2.7 on Lili's computer):

```
npm run format          # Prettier: formats HTML, CSS, JS, YAML, and Markdown
npm run format:check
python3 scripts/build.py
```

## Pull requests

- **Keep PRs under about 400 lines of code.** Split bigger work. Lili's data-entry PRs don't count.
- **Screenshots** of desktop and phone for every PR that changes how the site looks (before and
  after where it helps).
- **Review loop.** After opening a PR, get a Codex review. Fix its findings, then comment
  `@codex review` again, and repeat until Codex has no major findings. If Codex is unavailable, run
  a fresh Claude review instead, the same way.
- **Summarize each review** in a short PR comment: found, fixed, and still open.
