package co.societyofmind.notebooks;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.recognition.Ink;
import org.json.JSONArray;
import org.json.JSONObject;

/** Explicit language-pack download, local-only recognition of selected vector ink. */
@CapacitorPlugin(name = "HandwritingNative")
public class HandwritingNative extends Plugin {
    private static final String ENGINE = "android-digital-ink";
    private static final int MAX_STROKES = 1600;
    private static final int MAX_POINTS = 100000;

    private DigitalInkRecognitionModel modelFor(PluginCall call) throws Exception {
        String language = call.getString("language", "en-US");
        if (language == null || !language.matches("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}"))
            throw new IllegalArgumentException("Invalid handwriting language");
        DigitalInkRecognitionModelIdentifier id = DigitalInkRecognitionModelIdentifier.fromLanguageTag(language);
        if (id == null) throw new IllegalArgumentException("This handwriting language is not available");
        return DigitalInkRecognitionModel.builder(id).build();
    }

    private JSObject availability(boolean available, boolean downloaded) {
        JSObject result = new JSObject();
        result.put("available", available); result.put("ready", downloaded);
        result.put("requiresDownload", available && !downloaded); result.put("engine", ENGINE);
        return result;
    }

    @PluginMethod public void status(PluginCall call) {
        try {
            RemoteModelManager.getInstance().isModelDownloaded(modelFor(call))
                .addOnSuccessListener(ready -> call.resolve(availability(true, ready)))
                .addOnFailureListener(error -> call.reject("Could not check the local handwriting model"));
        } catch (Exception error) { call.resolve(availability(false, false)); }
    }

    @PluginMethod public void installModel(PluginCall call) {
        try {
            RemoteModelManager.getInstance().download(modelFor(call), new DownloadConditions.Builder().build())
                .addOnSuccessListener(ignored -> call.resolve(availability(true, true)))
                .addOnFailureListener(error -> call.reject("Language model download failed. Check network and device storage."));
        } catch (Exception error) { call.reject("Handwriting language model unavailable"); }
    }

    private Ink buildInk(PluginCall call) throws Exception {
        JSArray strokes = call.getArray("strokes");
        if (strokes == null || strokes.length() == 0 || strokes.length() > MAX_STROKES)
            throw new IllegalArgumentException("Select a smaller area of handwriting");
        Ink.Builder result = Ink.builder();
        int pointsTotal = 0;
        for (int i = 0; i < strokes.length(); i++) {
            JSONArray points = strokes.getJSONArray(i);
            pointsTotal += points.length();
            if (points.length() == 0 || pointsTotal > MAX_POINTS)
                throw new IllegalArgumentException("Select a smaller area of handwriting");
            Ink.Stroke.Builder stroke = Ink.Stroke.builder();
            for (int j = 0; j < points.length(); j++) {
                JSONObject point = points.getJSONObject(j);
                double x = point.getDouble("x"), y = point.getDouble("y");
                if (!Double.isFinite(x) || !Double.isFinite(y) || x < 0 || y < 0 || x > 2000 || y > 2000)
                    throw new IllegalArgumentException("Invalid handwriting point");
                // Older and synced pages store coordinates and pressure, not real touch timestamps.
                // Use the timestamp-free overload rather than fabricate timestamps.
                stroke.addPoint(Ink.Point.create((float)x, (float)y));
            }
            result.addStroke(stroke.build());
        }
        return result.build();
    }

    @PluginMethod public void recognizeInk(PluginCall call) {
        try {
            DigitalInkRecognitionModel model = modelFor(call);
            Ink ink = buildInk(call);
            RemoteModelManager.getInstance().isModelDownloaded(model)
                .addOnSuccessListener(ready -> {
                    if (!ready) { call.reject("Install the optional handwriting model first"); return; }
                    DigitalInkRecognizer recognizer;
                    try { recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model).build()); }
                    catch (Exception error) { call.reject("Could not start local handwriting recognition"); return; }
                    try {
                        recognizer.recognize(ink)
                            .addOnSuccessListener(result -> {
                                JSArray candidates = new JSArray(), scores = new JSArray();
                                for (int i = 0; i < Math.min(5, result.getCandidates().size()); i++) {
                                    String candidate = result.getCandidates().get(i).getText();
                                    if (candidate != null && !candidate.trim().isEmpty()) { candidates.put(candidate); Float score = result.getCandidates().get(i).getScore(); scores.put(score != null && Float.isFinite(score) ? score : JSONObject.NULL); }
                                }
                                JSObject out = new JSObject(); out.put("candidates", candidates); out.put("scores", scores); call.resolve(out);
                            })
                            .addOnFailureListener(error -> call.reject("Local handwriting recognition failed"))
                            .addOnCompleteListener(ignored -> recognizer.close());
                    } catch (Exception error) {
                        recognizer.close();
                        call.reject("Local handwriting recognition failed");
                    }
                })
                .addOnFailureListener(error -> call.reject("Could not check the local handwriting model"));
        } catch (Exception error) { call.reject("Invalid or oversized handwriting selection"); }
    }
}
