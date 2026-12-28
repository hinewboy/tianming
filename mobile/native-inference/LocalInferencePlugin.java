package com.tianming.history;

import android.app.ActivityManager;
import android.content.res.AssetFileDescriptor;
import android.content.Context;
import android.os.Process;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "LocalInference")
public final class LocalInferencePlugin extends Plugin {
    private static final String MODEL = "Qwen3.5-4B-Q4_K_S.gguf";
    private static final long MODEL_BYTES = 2590430368L;
    private static final ScheduledThreadPoolExecutor WORKER = new ScheduledThreadPoolExecutor(1, task ->
        new Thread(() -> {
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
            task.run();
        }, "tianming-inference"));
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private static ScheduledFuture<?> idleUnload;

    private static String selectLibrary() {
        // Some heterogeneous devices expose different features per core.
        boolean supported = false;
        try (java.io.BufferedReader cpu = new java.io.BufferedReader(new java.io.FileReader("/proc/cpuinfo"))) {
            String line;
            while ((line = cpu.readLine()) != null) {
                if (!line.startsWith("Features")) continue;
                if (!line.contains("asimddp")) return "tianming_local";
                supported = true;
            }
        } catch (IOException | SecurityException ignored) {
            return "tianming_local";
        }
        return supported ? "tianming_dot" : "tianming_local";
    }
    private static final String ENGINE = selectLibrary();

    private static native boolean loadModel(byte[] path, long offset);
    private static native byte[] previewBytes();
    private static final Object LOCK = new Object();
    private static String pending = "";
    private static boolean cancelled;
    private static native void setCancelled(boolean value);

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id", "");
        synchronized (LOCK) {
            if (!id.isEmpty() && id.equals(pending)) {
                cancelled = true;
                if (id.equals(active)) setCancelled(true);
            }
        }
        call.resolve();
    }

    private static volatile String active = "";
    private static native byte[] generate(byte[] prompt, int limit, int threads, int budget, int mode, int context, int thinking);
    private static native void unload();

    @PluginMethod
    public void complete(PluginCall call) {
        final String prompt = call.getString("prompt", "");
        final int limit = call.getInt("limit", 32);
        final int budget = call.getInt("budgetMs", 10000);
        final int mode = call.getInt("mode", 0);
        final int context = call.getInt("context", 2048);
        final int thinking = call.getInt("thinking", mode == 3 ? 64 : 0);
        if (context < 768 || context > 4096 || thinking < 0 || thinking > 256 ||
                limit < 1 || limit > 384 || mode < 1 || mode > 3 ||
                prompt.isEmpty() || prompt.length() > 4096) {
            call.reject("Invalid local prompt");
            return;
        }
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        ((ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(memory);
        if (memory.lowMemory || memory.availMem < 3000L * 1024 * 1024 || !BUSY.compareAndSet(false, true)) {
            call.reject("Local model busy or memory unavailable");
            return;
        }
        final String id = call.getString("id", "");
        synchronized (LOCK) { pending = id; cancelled = false; }
        WORKER.execute(() -> {
            boolean libraryLoaded = false;
            try {
                if (idleUnload != null) idleUnload.cancel(false);
                System.loadLibrary(ENGINE);
                libraryLoaded = true;
                try (AssetFileDescriptor asset = getContext().getAssets().openFd("public/vendor/models/" + MODEL)) {
                    String apk = getContext().getApplicationInfo().sourceDir;
                    if (asset.getLength() != MODEL_BYTES || !loadModel(apk.getBytes(StandardCharsets.UTF_8), asset.getStartOffset())) {
                        throw new IOException("Cannot map Qwen3.5");
                    }
                }
                synchronized (LOCK) {
                    if (cancelled) throw new IOException("Cancelled");
                    setCancelled(false);
                    active = id;
                }
                int threads = Math.min(4, Math.max(1, Runtime.getRuntime().availableProcessors() / 2));
                byte[] answer = generate(prompt.getBytes(StandardCharsets.UTF_8), limit, threads, budget, mode, context, thinking);
                JSObject result = new JSObject();
                result.put("text", new String(answer, StandardCharsets.UTF_8));
                result.put("mode", mode);
                synchronized (LOCK) {
                    if (cancelled) throw new IOException("Cancelled");
                    call.resolve(result);
                }
            } catch (Exception | LinkageError error) {
                call.reject("Local inference unavailable");
            } finally {
                synchronized (LOCK) { pending = ""; active = ""; }
                if (libraryLoaded) idleUnload = WORKER.schedule(LocalInferencePlugin::unload, 180, TimeUnit.SECONDS);
                BUSY.set(false);
            }
        });
    }

    @PluginMethod
    public void progress(PluginCall call) {
        String id = call.getString("id", "");
        JSObject result = new JSObject();
        if (!id.isEmpty() && id.equals(active)) {
            String text = new String(previewBytes(), StandardCharsets.UTF_8);
            if (id.equals(active) && text.indexOf('\uFFFD') < 0) result.put("text", text);
        }
        call.resolve(result);
    }
}
