const channel = new MessageChannel();

/** A turn of the event loop, without a timer: those are held to one a second while the browser pane is out of sight. */
export const breathe = () =>
  new Promise((r) => {
    channel.port1.onmessage = r;
    channel.port2.postMessage(0);
  });
