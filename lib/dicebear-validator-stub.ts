// The DiceBear Marbles definition is fixed and trusted, so the client build
// skips the ~115 KB of generated JSON-schema validators. Unit tests bundle the
// real validators and prove the options are valid.
export class StyleValidator {
  static validate() {}
}

export class OptionsValidator {
  static validate() {}
}
