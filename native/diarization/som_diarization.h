#ifndef SOM_DIARIZATION_H
#define SOM_DIARIZATION_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct SomDiarization SomDiarization;
/* library/model paths supplied exclusively by the app's verified asset store.
 * Never arbitrary JS paths. CPU provider only. One serialized call per context. */
SomDiarization *som_diarization_open(const char *library_path,const char *model_path);
void som_diarization_close(SomDiarization *ctx);
/* Output arrays owned by caller, all length counts in float elements. */
int som_diarization_run(SomDiarization *ctx,const float *features,size_t frames,
    const float *cached,size_t cached_frames,const int64_t *attention,size_t attention_count,
    float *logits,size_t logits_capacity,size_t *logits_count,
    float *embeds,size_t embeds_capacity,size_t *embeds_count,float *silence,size_t silence_capacity);
#ifdef __cplusplus
}
#endif
#endif
