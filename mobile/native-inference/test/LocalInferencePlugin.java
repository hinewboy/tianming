package com.tianming.history;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
public class LocalInferencePlugin {
    private static native void setCancelled(boolean value);
    private static native boolean loadModel(byte[] path,long offset);
    private static native byte[] generate(byte[] prompt, int limit, int threads, int budget, int mode, int context, int thinking);
    private static native byte[] previewBytes();
    public static void main(String[] args) throws Exception {
        System.load(args[0]);
        if (!loadModel(args[1].getBytes(StandardCharsets.UTF_8),Long.parseLong(args[2]))) throw new IllegalStateException("Cannot load model");
        if (args.length == 4 && args[3].equals("cancel-test")) {
            byte[] prompt = "请问今日朝中何事？".getBytes(StandardCharsets.UTF_8);
            Thread stop = new Thread(() -> {
                try { Thread.sleep(200); } catch (InterruptedException ignored) {}
                setCancelled(true);
            });
            long start = System.nanoTime();
            stop.start();
            byte[] cancelled = generate(prompt, 128, 2, 60000, 1, 2048, 0);
            stop.join();
            long ms = (System.nanoTime()-start)/1000000;
            if (cancelled.length != 0 || ms >= 10000) throw new AssertionError("Cancellation failed");
            setCancelled(false);
            byte[] fresh = generate(prompt, 2, 2, 60000, 2, 2048, 0);
            if (!new String(fresh, StandardCharsets.UTF_8).matches("[012]")) throw new AssertionError("Recovery failed");
            System.out.println("Cancellation and next generation passed in " + ms + " ms to cancel");
            return;
        }
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = reader.readLine()) != null;) {
            String[] input = line.split(" ", 6);
            byte[] p = Base64.getDecoder().decode(input[3]);
            long start = System.nanoTime();
            Thread preview = new Thread(() -> {
                try {
                    while (!Thread.interrupted()) {
                        Thread.sleep(50);
                        if (previewBytes().length > 2) {
                            System.err.println("FIRST_MS " + (System.nanoTime()-start)/1000000);
                            break;
                        }
                    }
                } catch (InterruptedException done) {}
            });
            preview.start();
            byte[] response = generate(p, Integer.parseInt(input[1]), 2,
                Integer.parseInt(input[2]), Integer.parseInt(input[0]),
                input.length > 4 ? Integer.parseInt(input[4]) : 2048,
                input.length > 5 ? Integer.parseInt(input[5]) : 64);
            preview.interrupt();
            System.err.println("TOTAL_MS " + (System.nanoTime()-start)/1000000);
            System.out.println("result:" + Base64.getEncoder().encodeToString(response));
        }
    }
}
