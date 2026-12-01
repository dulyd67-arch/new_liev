package com.livestar.live;

/**
 * Issues short-lived leases for native camera/microphone requests.
 * A trusted URL alone is insufficient: the current document must still be
 * usable and the app must be in the foreground when the request completes.
 * Called exclusively on the Android UI thread.
 */
public final class MediaRequestPolicy {
    private long generation;
    private boolean foreground = true;
    private boolean documentTrusted;
    private boolean closed;

    public void documentStarted(boolean trusted) {
        generation++;
        documentTrusted = trusted;
    }

    public void invalidateDocument() {
        generation++;
        documentTrusted = false;
    }

    public void pause() {
        foreground = false;
        generation++;
    }

    public void resume() {
        foreground = true;
    }

    public void close() {
        closed = true;
        invalidateDocument();
    }

    public boolean canRequest() {
        return foreground && documentTrusted && !closed;
    }

    public long requestLease() {
        return canRequest() ? generation : -1;
    }

    public boolean canComplete(long lease) {
        return lease >= 0 && canRequest() && lease == generation;
    }
}
