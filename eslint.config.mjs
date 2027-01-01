import nameRules from "./name-rules.json" with { type: "json" };

export default [
  { ignores: ["dist/", ".cache/"] },
  {
    rules: {
      "id-length": [
        "error",
        {
          min: nameRules.minLength,
          exceptions: nameRules.allowedShortNames,
          properties: "never",
        },
      ],
      curly: ["error", "all"],
    },
  },
];
