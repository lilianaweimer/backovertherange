export default [
  { ignores: ["dist/", ".cache/"] },
  {
    rules: {
      "id-length": [
        "error",
        { min: 3, properties: "never", exceptions: ["i", "$", "id", "on", "x", "y", "dx", "dy"] },
      ],
      curly: ["error", "all"],
    },
  },
];
