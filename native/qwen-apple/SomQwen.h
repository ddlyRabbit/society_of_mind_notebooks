#ifndef SOM_QWEN_H
#define SOM_QWEN_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
#if defined(__GNUC__)
#define SOM_QWEN_API __attribute__((visibility("default")))
#else
#define SOM_QWEN_API
#endif
typedef int32_t (*som_qwen_cancel)(void *context);
// Uses the exact verified local model and a bounded fixed-purpose prompt.
// Returns no raw logs. Backend: 1 = native CPU, 2 = Metal layer offload proved.
SOM_QWEN_API int32_t som_qwen_select(const char *model, const char *prompt, const char *grammar, int32_t metal, som_qwen_cancel cancel, void *context, char *output, size_t capacity, int32_t *backend);
#ifndef __APPLE__
// The memory of the largest separate graphics card in bytes, and its name. 0 when there is none.
SOM_QWEN_API uint64_t som_qwen_card(char *name, size_t capacity);
// One graphics chip by its place among them, also one that shares the processor's memory. -1, as at
// the start, is the largest separate card. A chip with less room holds a part of the model.
SOM_QWEN_API void som_qwen_use_card(int32_t index);
#else
static inline void som_qwen_use_card(int32_t index) { (void)index; }
#endif
#ifdef SOM_QWEN_PICTURES
// The same model and its picture part answer about one PNG or JPEG of at most 4 MB.
SOM_QWEN_API int32_t som_qwen_read(const char *model, const char *projector, const char *prompt, const char *grammar, const unsigned char *picture, size_t bytes, int32_t metal, som_qwen_cancel cancel, void *context, char *output, size_t capacity, int32_t *backend);
#endif
SOM_QWEN_API void som_qwen_release(void);
#ifdef __cplusplus
}
#endif
#endif
