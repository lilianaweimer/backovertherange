# Rules for working on Back Over the Range

These rules apply to anyone changing this repository, people and AI helpers alike. The number one
rule: **remember a human is reviewing this code.**

Lili's [Code rules](https://app.notion.com/p/445990de904f81e19d75d776c1a6a399) page in Notion covers
all of Lili's code projects and is the current version. Read it before writing code or opening a PR.
If it differs from this file, the page wins. Below is a summary for anyone who can't open it, plus
the rules that are only for this project.

## Code

- **Keep it simple.** Pick the simplest thing that does the job. Ask what a human developer would
  write and could easily maintain, not what's shortest or most optimal. Reuse code that already
  exists, or a well-known package, before writing your own, and name any new package at the top of
  the PR with why it's needed. Anything used more than once becomes a shared function or CSS class.
  A true one-off can stay inline.
- **Security checks never slip.** Never turn one off or skip it to get a PR through. Keep passwords,
  keys, and tokens out of the code. Before adding a package, check that it's well known, still
  looked after, and has no known security problems.
- **Readable names.** Function and variable names are written out. In JavaScript and Python, write
  `place`, `entry`, `guide`, or `event`, not `p`, `e`, or `g`. Avoid jargon and squashed-together
  words, even common ones, like `lerp`. Say what it does in plain words, like `valueBetween`. A name
  that a package sets is fine where you call it. A loop counter like `i` is fine, and so are `x` and
  `y` for a position, and the `$` and `esc` helpers in `site/app.js`.
- **Always use braces on `if`,** early returns included, with the body on its own line. Python has
  no braces, but the body still gets its own line.
- **No nested ternaries.** Write a plain `if` instead.
- **No bare `true` or `false` arguments** that change what a function does. Use two functions or a
  named choice.
- **Name shared values once.** A number used in more than one place gets a name. Any value used in
  more than one file, like a number, a piece of text, or a storage key, lives in a shared constants
  file, in tests too. Group constants by what they're for, and keep a value used in only one file
  there. Colors come from the variables at the top of `site/style.css`.
- **Shared helper files.** A function used in more than one file lives in a helpers file, and each
  place imports it. Repeated test setup, sample data, and checks get a test helpers file. Look for
  an existing helper first, and group helpers by what they're for, not in one catch-all file. A
  function used in only one file stays there.
- **Files under about 150 lines** where that works. It's a goal, not a requirement.
- **Few comments.** Write code that's clear without them. Add one only when the reason isn't obvious
  from the code, and keep it to a line or so. A longer one uses multiline syntax, like `/* */`, not
  a stack of `//` lines. If something needs more explaining, make the code simpler first. After
  that, explain a change in a comment on the PR, and how something works in the Developer docs in
  Notion, starting from
  [How the site works](https://app.notion.com/p/445990de904f81cca480c3d9927ff2a9).
- **Regexes: few and easy to read.** Ask what a human developer would write and could easily
  maintain. That's usually plain code, like `startsWith`, `includes`, or `split`, or a well-known
  package for reading code, HTML, or Markdown. The occasional short regex is fine if it's easy to
  read and maintain. Naming a regex doesn't make it fine by itself, and several in one file is a
  sign to change the approach. If one is still the simplest way, keep it short, name it for what it
  matches, and add a one-line comment with an example match, like `// matches "2026-12-31"`. Split a
  long one into smaller named steps, and test what it matches and what it doesn't.
- **Say why a check is turned off.** A comment that turns off a lint check gives the reason on the
  same line. Fix the code first where you can.
- **No leftover debugging lines.** Scripts that print their results can keep them.
- **Fix old code as you touch it.** If a PR changes a file, it also brings that file up to these
  rules. No separate big cleanups.

## Only for this project

- **Words stay out of code.** Text a reader sees and Lili might want to change goes in
  `content/*.md` or `data/*.yml`, never hard-coded in `site/app.js`, `site/index.html`, or
  `scripts/`.
- **No emoji on the site.** Decoration is the GeoCities GIFs in `site/images/` or plain text.
  Category icons are [Phosphor](https://phosphoricons.com), fill style.
- **Works on phone and desktop.** Check both for every change to how the site looks.
- **Don't hard-code the region.** The site starts in the American West but may grow beyond it.

## Writing

- **Oxford commas everywhere:** site text, comments, commit messages, and PRs.
- **Short labels.** Keep buttons, menus, and helper lines short. The guides' passages and the pages
  people come to read aren't covered.
- **Keep the README up to date** in the same PR that changes setup, commands, or features, and
  **document every new data field or how-to** in the README and on the Notion planning page, in
  detail, with sample code blocks.

## Before each commit

Run the same checks GitHub runs (use `python3`; `python` is 2.7 on Lili's computer):

```
npm run format          # Prettier: formats HTML, CSS, JS, YAML, and Markdown
npm run format:check
npm run lint            # names and braces
npm test
python3 scripts/build.py
```

## Pull requests

- **Small commits,** with one thing in each.
- **Test the sad path.** Every PR tests what happens when things go wrong. That includes edge cases,
  like empty, missing, or extreme values, and regressions. A bug fix adds a test that fails without
  the fix, and tests for what already worked still pass.
- **Keep PRs under about 400 lines of code.** A bigger PR says why at the top. Lili's data-entry PRs
  don't count, and neither do mechanical cleanups such as renames across a whole file.
- **Screenshots** of desktop and phone for every PR that changes how the site looks (before and
  after where it helps).
- **PRs go into `main`,** never into another PR's branch. Each PR's author fixes its conflicts and
  answers its comments.
- **Lili merges,** lowest PR number first. AI helpers never do. A PR that can't follow that order
  says so at the top, with why.

### Reviews

1. Open the PR as a draft. It stays one until its reviews are done.
2. Get an independent review from a reviewer that didn't write the PR. It always looks for security
   problems, like exposed keys and unchecked input. Fix what it finds, and have a fresh reviewer
   check the fixes.
3. When that review is clean, comment `@codex review` once. A 👍 on the PR or a "Didn't find any
   major issues" comment means it's clean; the ✅ Completed check only means it ran. Ask again only
   if the fixes changed more than about 100 lines, or touched saved data. PRs that only change docs
   or wording skip Codex. While Codex is out of usage, the independent review stands in for it.
4. Post a summary only when a review found something, and a short wrap-up when all the reviews are
   done. Then mark the PR ready, which means ready for Lili.
