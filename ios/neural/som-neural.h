#pragma once
#include <stdbool.h>
#ifdef __cplusplus
extern "C" {
#endif
// The speech model's encoder on the Neural Engine of an iPhone or iPad; whisper.cpp does the rest.
/// A compiled Core ML model for the next whisper context, or NULL for none.
__attribute__((visibility("default"))) void som_neural_use(const char * model);
/// The last context really has it.
__attribute__((visibility("default"))) bool som_neural_loaded(void);
/// Core ML gave no answer since som_neural_use; what whisper wrote then is worth nothing.
__attribute__((visibility("default"))) bool som_neural_failed(void);
/// Writes the weight file of the Core ML model from whisper's own model file. 0 when it worked.
__attribute__((visibility("default"))) int som_neural_weights(const char * model, const char * map, const char * weights);
#ifdef __cplusplus
}
#endif
