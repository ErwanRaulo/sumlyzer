import js from "@eslint/js";

const NO_EXIT = { object: "process", property: "exit", message: "Only bin/sumlyzer.mjs exits: it decides the exit code." };
const NO_PROCESS_EVENTS = ["on", "once", "addListener", "prependListener", "prependOnceListener"].map((property) => ({
  object: "process",
  property,
  message: "Only bin/sumlyzer.mjs listens to process events: it passes an AbortSignal to main()."
}));

export default [
  { ignores: ["coverage/", "docs/", "test/**/*-fixture/"] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: "module" },
    rules: {
      // tsc --checkJs already reports undefined names, knowing Node's globals.
      "no-undef": "off",
      "prefer-const": "error",
      eqeqeq: ["error", "smart"]
    }
  },
  {
    files: ["src/**/*.mjs"],
    rules: {
      "no-restricted-properties": ["error", NO_EXIT, ...NO_PROCESS_EVENTS]
    }
  },
  {
    files: ["src/**/*.mjs"],
    ignores: ["src/reporter.mjs"],
    rules: {
      "no-console": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.object.name='process'][object.property.name=/^std(out|err)$/]",
          message: "Only reporter.mjs writes output."
        }
      ]
    }
  }
];
