"use strict";

const back = document.getElementById("back");
document.getElementById("host").textContent = decodeURIComponent(location.hash.slice(1));
back.hidden = history.length < 2;
back.addEventListener("click", () => history.back());
