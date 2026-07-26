# Golden Formulae API

The `CalculusParser` module is responsible for synthesizing and parsing Golden Grammar into executable `NumerakGraph` nodes.

## `CalculusParser`
Parses mathematical logic specifically designed for non-statistical learning. 

### `parse(expression_string)`
Parses a Golden Calculus expression (e.g., `Z * (W / M)`) into a `GoldenAST`.

### `compile(ast, numerakGraph)`
Injects the `GoldenAST` directly into the current `NumerakGraph` context, effectively appending the underlying arithmetic and PBA nodes required to execute the expression.

## `GoldenAST`
The abstract syntax tree output of the `CalculusParser`. Contains properties denoting whether a subtree evaluates to a Prime Summary, a tensor, or a Zeckendorf map.
