---
"@mark1russell7/conventions": patch
---

The YAML reader of workflows gives more facts. `parseWorkflow` gives the `inputs` of `on.workflow_call` with their type, description, `required` and default. Each step has its `id` and its `env`. The new function `parseAction` reads an action file with the same parser. It gives the name, the description, `runs.using`, the inputs and the steps of a composite action.
