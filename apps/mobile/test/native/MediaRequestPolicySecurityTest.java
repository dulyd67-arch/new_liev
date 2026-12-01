package com.livestar.live;

/** Offline JVM regression checks; no Android permission result is simulated. */
public final class MediaRequestPolicySecurityTest {
    private static int checks;

    private static void require(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }

    private static MediaRequestPolicy trusted() {
        MediaRequestPolicy policy = new MediaRequestPolicy();
        policy.documentStarted(true);
        return policy;
    }

    public static void main(String[] args) {
        MediaRequestPolicy initial = new MediaRequestPolicy();
        require(!initial.canRequest() && initial.requestLease() == -1, "No document may request media");
        require(!initial.canComplete(-1), "A denied lease cannot be completed");
        checks++;

        MediaRequestPolicy current = trusted();
        require(current.canRequest() && current.canComplete(current.requestLease()), "A visible trusted document may request media");
        checks++;

        MediaRequestPolicy background = trusted();
        long beforePause = background.requestLease();
        background.pause();
        require(!background.canRequest() && background.requestLease() == -1, "A late request after onStop must be denied");
        require(!background.canComplete(beforePause), "A permission prompt cannot complete after onStop");
        checks++;

        background.resume();
        require(!background.canComplete(beforePause), "Resuming must not resurrect a stale permission prompt");
        require(background.canComplete(background.requestLease()), "A new foreground request remains functional");
        checks++;

        MediaRequestPolicy navigation = trusted();
        long oldDocument = navigation.requestLease();
        navigation.documentStarted(true);
        require(!navigation.canComplete(oldDocument), "Same-origin navigation must invalidate the previous document's prompt");
        require(navigation.canComplete(navigation.requestLease()), "The new trusted document can request media");
        checks++;

        MediaRequestPolicy failed = trusted();
        long beforeFailure = failed.requestLease();
        failed.invalidateDocument();
        failed.resume();
        require(!failed.canComplete(beforeFailure) && !failed.canRequest(), "A network/TLS failure cannot retain media capability");
        checks++;

        failed.documentStarted(true);
        require(failed.canRequest() && !failed.canComplete(beforeFailure), "Retry requires a fresh document and fresh request");
        checks++;

        MediaRequestPolicy untrusted = trusted();
        long beforeRedirect = untrusted.requestLease();
        untrusted.documentStarted(false);
        untrusted.resume();
        require(!untrusted.canRequest() && !untrusted.canComplete(beforeRedirect), "An untrusted document must not inherit media capability");
        checks++;

        MediaRequestPolicy disposed = trusted();
        long beforeDispose = disposed.requestLease();
        disposed.close();
        disposed.resume();
        disposed.documentStarted(true);
        require(!disposed.canRequest() && !disposed.canComplete(beforeDispose), "A disposed browser cannot regain media capability");
        checks++;

        System.out.println("{\"passed\":true,\"jvmPolicyChecks\":" + checks + "}");
    }
}
