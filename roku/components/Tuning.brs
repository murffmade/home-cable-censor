sub initTuning()
    m.loadingSignal = false
    m.tuningDelayReady = false
    m.snowFrame = 0
    m.tuning = m.top.findNode("tuning")
    colors = ["0xbebebeff","0xbaba00ff","0x00babaff","0x00ba00ff","0xba00baff","0xba0000ff","0x0000baff"]
    for i = 0 to 6
        bar = CreateObject("roSGNode", "Rectangle")
        bar.translation = [i * 183,0]
        bar.width = 183
        bar.height = 720
        bar.color = colors[i]
        m.top.findNode("tuningBars").appendChild(bar)
    end for
    m.top.findNode("snowTimer").observeField("fire", "animateSnow")
    m.top.findNode("tuningDelay").observeField("fire", "revealTuning")
end sub

sub setTuning(loading as boolean)
    delay = m.top.findNode("tuningDelay")
    if loading and not m.loadingSignal
        m.tuningDelayReady = false
        delay.control = "stop"
        delay.control = "start"
    else if not loading
        delay.control = "stop"
        m.tuningDelayReady = false
    end if
    m.loadingSignal = loading
    paintTuning()
end sub

sub revealTuning()
    if not m.loadingSignal then return
    m.tuningDelayReady = true
    paintTuning()
end sub

sub paintTuning()
    visible = (m.adultSnow or (m.loadingSignal and m.tuningDelayReady)) and not m.vodOpen
    wasVisible = m.tuning.visible
    m.tuning.visible = visible
    m.top.findNode("tuningBars").visible = not m.adultSnow
    m.top.findNode("tuningSnow").opacity = 0.24
    if m.adultSnow then m.top.findNode("tuningSnow").opacity = 1
    m.top.findNode("tuningTitle").text = "TUNING IN"
    m.top.findNode("tuningMessage").text = "HOME CABLE / PLEASE STAND BY"
    if m.adultSnow
        m.top.findNode("tuningTitle").text = "HIDDEN CHANNEL LOCKED"
        m.top.findNode("tuningMessage").text = "PRESS OK TO ENTER YOUR PIN"
    end if
    if m.guideOpen
        m.tuning.translation = [880,90]
        m.tuning.scale = [0.275,0.275]
    else
        m.tuning.translation = [0,0]
        m.tuning.scale = [1,1]
    end if
    timer = m.top.findNode("snowTimer")
    if visible and not wasVisible then timer.control = "start"
    if not visible then timer.control = "stop"
end sub

sub animateSnow()
    m.snowFrame = (m.snowFrame + 1) mod 4
    m.top.findNode("tuningSnow").uri = "pkg:/images/tuning/snow-" + m.snowFrame.ToStr() + ".png"
end sub
