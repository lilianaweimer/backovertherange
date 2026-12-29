// The JavaScript half of `npm run lint`: names and braces. Prettier handles the formatting.
export default [
  { ignores: ["dist/", ".cache/"] },
  {
    rules: {
      // Short names that are fine: the loop counter, the `$` helper in site/app.js, real words, a position,
      // and the distance a finger has moved. Add one here only if it reads clearly on its own.
      "id-length": [
        "error",
        { min: 3, properties: "never", exceptions: ["i", "$", "id", "on", "x", "y", "dx", "dy"] },
      ],
      curly: ["error", "all"],
    },
  },
];
