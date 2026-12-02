"use strict";
document.querySelectorAll(".checkout-button").forEach((button) => {
  button.addEventListener("click", async () => {
    const output = button.closest(".price-card").querySelector(".checkout-result");
    button.disabled = true;
    output.textContent = "Opening secure checkout…";
    try {
      const response = await fetch(`/api/checkout/${encodeURIComponent(button.dataset.plan)}/session`, {
        method: "POST",
        credentials: "same-origin",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({billing_cycle: button.dataset.cycle})
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message || "Checkout is unavailable.");
      const destination = new URL(result.url);
      if (destination.protocol !== "https:" || destination.hostname !== "checkout.stripe.com") throw new Error("Checkout returned an invalid destination.");
      window.location.assign(destination.href);
    } catch (error) {
      output.textContent = error.message || "Checkout is unavailable.";
      button.disabled = false;
    }
  });
});
