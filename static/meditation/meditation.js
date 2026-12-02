(function(){
  // A slow, even cycle. Nothing clever - the point is that it is predictable enough
  // to stop thinking about. Self-paced: the visuals lead, they do not push.
  var STEPS = [
    { id:"f-in",   cue:"Breathe in",  secs:4 },
    { id:"f-hold", cue:"Rest",        secs:4 },
    { id:"f-out",  cue:"Breathe out", secs:6 }
  ];
  var frames = document.getElementById("frames");
  var cue = document.getElementById("cue");
  var count = document.getElementById("count");
  var go = document.getElementById("go");
  var audio = document.getElementById("audio");
  var i = 0, left = 0, timer = null, running = false, cycles = 0;

  function show(id){
    [].forEach.call(frames.children, function(img){ img.classList.toggle("on", img.id === id); });
  }

  function tick(){
    left -= 1;
    if (left > 0){ count.textContent = left + (left === 1 ? " second" : " seconds"); return; }
    i = (i + 1) % STEPS.length;
    if (i === 0) cycles += 1;
    start();
  }

  function start(){
    var s = STEPS[i];
    show(s.id); cue.textContent = s.cue; left = s.secs;
    count.textContent = left + " seconds" + (cycles ? "  ·  round " + (cycles + 1) : "");
  }

  go.addEventListener("click", function(){
    running = !running;
    if (running){
      go.textContent = "Pause"; i = STEPS.length - 1; cycles = 0; tick();
      timer = setInterval(tick, 1000);
    } else {
      clearInterval(timer); go.textContent = "Begin";
      cue.textContent = "Resting"; count.textContent = "Start again whenever you like.";
    }
  });

  document.getElementById("sound").addEventListener("click", function(){
    if (audio.paused){ audio.play().catch(function(){}); this.textContent = "Sound off"; }
    else { audio.pause(); this.textContent = "Sound on"; }
  });

  document.getElementById("dim").addEventListener("click", function(){
    var on = document.body.classList.toggle("dim");
    this.textContent = on ? "Undim" : "Dim screen";
  });
})();
