(function () {
  "use strict";

  // Hollis — the peer companion. A guy who's done the chair, keeping you company.
  // Morale & quiet company ONLY — never anything clinical.
  var HOLLIS = "/static/chairside/hollis/";
  var HOLLIS_FOR = {
    arrival: "hollis_arrival",
    middle: "hollis_middle_1",
    departure: "hollis_departure"
  };
  var hollisOn = false;
  var hollisAudio = document.getElementById("hollisAudio");
  var music = null;
  var musicVolumeBeforeSpeech = null;
  var currentGreeting = 0;

  function restoreMusicVolume() {
    if (musicVolumeBeforeSpeech !== null) {
      if (music) music.volume = musicVolumeBeforeSpeech;
      musicVolumeBeforeSpeech = null;
    }
  }

  function hollisSay(clip) {
    if (!hollisOn || !clip || !hollisAudio) return;
    hollisAudio.src = HOLLIS + clip + ".mp3";
    var greeting = ++currentGreeting;
    if (music && !music.paused && musicVolumeBeforeSpeech === null) {
      musicVolumeBeforeSpeech = music.volume;
      music.volume = musicVolumeBeforeSpeech * 0.25;
    }
    hollisAudio.play().catch(function () {
      if (greeting === currentGreeting) restoreMusicVolume();
    });
  }

  if (hollisAudio) {
    hollisAudio.addEventListener("ended", restoreMusicVolume);
    hollisAudio.addEventListener("error", restoreMusicVolume);
  }

  var hollisBtn = document.getElementById("hollis");
  var hollisNote = document.getElementById("hollisNote");
  if (hollisBtn) {
    hollisBtn.addEventListener("click", function () {
      hollisOn = !hollisOn;
      this.textContent = hollisOn ? "Hollis: on" : "Hollis: off";
      this.setAttribute("aria-pressed", String(hollisOn));
      if (!hollisOn) {
        currentGreeting++;
        if (hollisAudio) hollisAudio.pause();
        restoreMusicVolume();
      }
      if (hollisNote) {
        hollisNote.style.display = hollisOn ? "block" : "none";
      }
    });
  }

  window.__hollisPhase = function (id) {
    hollisSay(HOLLIS_FOR[id]);
  };
  window.__hollisBindMusic = function (a) {
    music = a;
  };

  var IDR = "https://assets.northstarprime.net/idr_audio/";
  var LOCAL = "/static/chairside/";

  // Three phases of the day in the chair.
  var PHASES = [
    {
      id: "arrival",
      name: "Arrival",
      chip: "Phase 1 · Arrival",
      note: "Getting settled. Low and steady — no rush.",
      blurb: "needle-in, finding your spot",
      fractionStart: 0.0,
      fractionEnd: 0.12,
      tracks: [
        LOCAL + "arrival.mp3",
        IDR + "ambient/black_glass_chapel.mp3",
        IDR + "orchestral/overture_for_a_closed_channel.mp3",
        IDR + "folk/the_antenna_on_the_hill.mp3"
      ]
    },
    {
      id: "middle",
      name: "The Long Middle",
      chip: "Phase 2 · The Long Middle",
      note: "The deep stretch. It shifts around so it doesn't wear out.",
      blurb: "the hours — boredom, tiredness, the odd bad patch",
      fractionStart: 0.12,
      fractionEnd: 0.88,
      tracks: [
        LOCAL + "long_middle.mp3",
        IDR + "ambient/nightside_frequencies.mp3",
        IDR + "jazz/the_frequency_quartet.mp3",
        IDR + "ambient/terminal_lounge.mp3",
        IDR + "orchestral/coronation.mp3",
        IDR + "jazz/the_setup.mp3",
        IDR + "folk/company_town.mp3",
        IDR + "orchestral/the_last_empire_falls.mp3"
      ]
    },
    {
      id: "departure",
      name: "Departure",
      chip: "Phase 3 · Departure",
      note: "Coming back out. Warm, and then quiet.",
      blurb: "unhooking, heading home",
      fractionStart: 0.88,
      fractionEnd: 1.0,
      tracks: [
        LOCAL + "departure.mp3",
        IDR + "ambient/terminal_lounge.mp3",
        IDR + "folk/moonshine_hoedown.mp3"
      ]
    }
  ];

  var audio = document.getElementById("audio");
  var playBtn = document.getElementById("play");
  var nowEl = document.getElementById("now");
  var nameEl = document.getElementById("phaseName");
  var noteEl = document.getElementById("phaseNote");
  var phaseChipEl = document.getElementById("phaseChip");
  var arcTimerEl = document.getElementById("arcTimer");
  var arcRemainingEl = document.getElementById("arcRemaining");
  var arcProgressEl = document.getElementById("arcProgress");
  var list = document.getElementById("phases");
  var durationButtons = document.querySelectorAll(".duration-btn");
  var durationNoteEl = document.getElementById("durationNote");

  var pi = 0;
  var ti = 0;
  var started = false;
  var timerInterval = null;
  var elapsedSeconds = 0;
  var sessionHours = 7; // Default 7 hours based on lived experience
  var totalSeconds = sessionHours * 3600;
  var ARC_CIRCUMFERENCE = 728.85; // 2 * Math.PI * 116

  window.__hollisBindMusic(audio);

  // Build Phase Chapter List
  PHASES.forEach(function (p, i) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "phase-btn";
    b.setAttribute("aria-current", i === 0 ? "true" : "false");
    b.innerHTML =
      '<span class="dot"></span><span><strong>' +
      p.name +
      "</strong><small>" +
      p.blurb +
      "</small></span>";
    b.addEventListener("click", function () {
      goTo(i, 0);
    });
    list.appendChild(b);
  });

  function formatTime(sec) {
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    var pad = function (n) {
      return (n < 10 ? "0" : "") + n;
    };
    return pad(h) + ":" + pad(m) + ":" + pad(s);
  }

  function formatRemaining(secRemaining) {
    if (secRemaining <= 0) return "Session complete";
    var h = Math.floor(secRemaining / 3600);
    var m = Math.floor((secRemaining % 3600) / 60);
    if (h > 0) {
      return h + "h " + (m < 10 ? "0" : "") + m + "m remaining";
    }
    return m + "m remaining";
  }

  function updateArc() {
    var fraction = Math.min(elapsedSeconds / totalSeconds, 1.0);
    var offset = ARC_CIRCUMFERENCE - fraction * ARC_CIRCUMFERENCE;
    if (arcProgressEl) {
      arcProgressEl.style.strokeDashoffset = offset.toFixed(2);
    }
    if (arcTimerEl) {
      arcTimerEl.textContent = formatTime(elapsedSeconds);
    }
    if (arcRemainingEl) {
      var remaining = Math.max(0, totalSeconds - elapsedSeconds);
      arcRemainingEl.textContent = formatRemaining(remaining);
    }

    // Auto-progress suggestion across phases if session time naturally enters the next phase
    if (started) {
      if (pi === 0 && fraction >= PHASES[0].fractionEnd) {
        goTo(1, 0);
      } else if (pi === 1 && fraction >= PHASES[1].fractionEnd) {
        goTo(2, 0);
      }
    }
  }

  function startSessionTimer() {
    if (timerInterval) return;
    timerInterval = setInterval(function () {
      elapsedSeconds += 1;
      updateArc();
    }, 1000);
  }

  function pauseSessionTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // Duration selection handlers
  durationButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      durationButtons.forEach(function (b) {
        b.classList.remove("active");
        b.setAttribute("aria-checked", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-checked", "true");

      sessionHours = parseInt(btn.getAttribute("data-hours"), 10) || 7;
      totalSeconds = sessionHours * 3600;

      if (durationNoteEl) {
        if (sessionHours === 7) {
          durationNoteEl.textContent = "7 hours (standard clinic / nocturnal + setup)";
        } else if (sessionHours === 6) {
          durationNoteEl.textContent = "6 hours (extended clinic schedule)";
        } else if (sessionHours === 5) {
          durationNoteEl.textContent = "5 hours (mid-length session arc)";
        } else {
          durationNoteEl.textContent = "4 hours (standard daytime run)";
        }
      }

      updateArc();
    });
  });

  function label(url) {
    var f = url.split("/").pop().replace(/\.mp3$/, "").replace(/_/g, " ");
    return f.replace(/\b\w/g, function (c) {
      return c.toUpperCase();
    });
  }

  function paint() {
    var p = PHASES[pi];
    if (nameEl) nameEl.textContent = p.name;
    if (noteEl) noteEl.textContent = p.note;
    if (phaseChipEl) phaseChipEl.textContent = p.chip;

    [].forEach.call(list.children, function (el, i) {
      el.setAttribute("aria-current", i === pi ? "true" : "false");
    });
  }

  function load(play) {
    var p = PHASES[pi];
    audio.src = p.tracks[ti % p.tracks.length];
    if (nowEl) {
      nowEl.textContent = "Playing — " + label(audio.src);
    }
    if (play) {
      audio.play().catch(function () {
        if (nowEl) nowEl.textContent = "Tap Start Session to begin.";
      });
    }
  }

  function goTo(nextPhase, nextTrack) {
    var changed = nextPhase !== pi;
    pi = nextPhase;
    ti = nextTrack;
    paint();
    load(started);
    if (changed || started) {
      window.__hollisPhase(PHASES[pi].id); // Hollis greets when phase changes
    }
  }

  // Auto-advance track within the phase
  audio.addEventListener("ended", function () {
    ti += 1;
    load(true);
  });
  audio.addEventListener("error", function () {
    ti += 1;
    load(started);
  });

  if (playBtn) {
    playBtn.addEventListener("click", function () {
      if (!started) {
        started = true;
        load(true);
        playBtn.textContent = "Pause";
        startSessionTimer();
        window.__hollisPhase(PHASES[pi].id);
        return;
      }
      if (audio.paused) {
        audio.play();
        playBtn.textContent = "Pause";
        startSessionTimer();
      } else {
        audio.pause();
        playBtn.textContent = "Resume";
        pauseSessionTimer();
      }
    });
  }

  var skipBtn = document.getElementById("skip");
  if (skipBtn) {
    skipBtn.addEventListener("click", function () {
      ti += 1;
      load(true);
      started = true;
      if (playBtn) playBtn.textContent = "Pause";
      startSessionTimer();
    });
  }

  var dimBtn = document.getElementById("dim");
  if (dimBtn) {
    dimBtn.addEventListener("click", function () {
      var on = document.body.classList.toggle("dim");
      this.textContent = on ? "Undim" : "Dim screen";
    });
  }

  paint();
  updateArc();
})();
