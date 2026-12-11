sub initTapeTransport()
    m.tapeInitialized = true
    m.tapeSearching = false
    m.tapeCueing = false
    m.tapeSpeed = 0
    m.tapeFrame = 0
    m.tapeClock = CreateObject("roTimespan")
    m.tapeTickClock = CreateObject("roTimespan")
    m.top.findNode("tapeTimer").observeField("fire", "tickTapeTransport")
    m.top.findNode("tapeTimer").control = "start"
    lines = m.top.findNode("tapeScanlines")
    for y = 0 to 720 step 8
        stripe = CreateObject("roSGNode", "Rectangle")
        stripe.translation = [0,y]
        stripe.width = 1280
        stripe.height = 2
        stripe.color = "0x00000055"
        lines.appendChild(stripe)
    end for
end sub

sub hideTapeTransport()
    if m.tapeInitialized <> true then return
    m.tapeSearching = false
    m.tapeCueing = false
    m.top.findNode("tapeInfo").visible = false
    m.top.findNode("tapeEffect").visible = false
end sub

function tapeSourcePosition() as double
    if m.tapeSearching then return m.tapeDestination + 0#
    if not m.vodReady and m.vodRequestedOffset <> invalid then return m.vodRequestedOffset + 0#
    return m.video.position + m.vodTimestampBase + 0#
end function

sub showTapeTransport()
    if m.tapeInitialized <> true then return
    m.tapeClock.Mark()
    m.top.findNode("tapeInfo").visible = true
    drawTapeTransport()
end sub

sub drawTapeTransport()
    if m.vodItem = invalid then return
    duration = m.vodItem.duration
    position = tapeSourcePosition()
    if position < 0 then position = 0
    if position > duration then position = duration
    mode = "PLAY"
    if m.video.state = "paused" then mode = "PAUSE"
    if not m.vodReady or m.tapeCueing then mode = "TRACKING"
    if m.tapeSearching
        mode = "FF >> " + Abs(m.tapeSpeed).ToStr() + "x"
        if m.tapeSpeed < 0 then mode = "<< REW " + Abs(m.tapeSpeed).ToStr() + "x"
    end if
    m.top.findNode("tapeMode").text = mode
    m.top.findNode("tapeClockText").text = tapeCounter(position) + "  /  " + tapeCounter(duration)
    m.top.findNode("tapeRemaining").text = "-" + tapeCounter(duration - position) + " LEFT"
    if duration > 0 then m.top.findNode("tapeProgress").width = 1120 * position / duration
    m.top.findNode("tapeOSD").text = mode + "    " + tapeCounter(position)
    help = "<< / >> TAPE SEARCH   LEFT / RIGHT 10 SEC   PLAY PAUSE   UP INFO   BACK OPTIONS"
    if m.tapeSearching then help = "<< / >> 4x / 8x / 16x / 32x   PLAY OR OK WATCH HERE   BACK CANCEL"
    if m.vodCensored = true then help = "CENSOR MODE ON   " + help
    m.top.findNode("tapeHelp").text = help
end sub

sub tickTapeTransport()
    if not m.vodPlaying or m.vodOpen
        hideTapeTransport()
        return
    end if
    if m.vodReady and not m.tapeSearching and m.censorSkipScenes <> invalid and m.video.state = "playing"
        at = tapeSourcePosition()
        for each scene in m.censorSkipScenes
            if at >= scene.start - 0.15 and at < scene.end + 0.15
                m.video.seek = scene.end + 0.16 - m.vodTimestampBase
                exit for
            end if
        end for
    end if
    if m.tapeSearching
        delta = m.tapeTickClock.TotalMilliseconds() / 1000#
        m.tapeTickClock.Mark()
        if delta > 0.5 then delta = 0.5
        m.tapeDestination = m.tapeDestination + delta * m.tapeSpeed
        if m.tapeDestination < 0 then m.tapeDestination = 0
        if m.tapeDestination > m.vodItem.duration - 1 then m.tapeDestination = m.vodItem.duration - 1
        m.tapeFrame++
        m.top.findNode("tapeSnow").uri = "pkg:/images/tuning/snow-" + (m.tapeFrame mod 4).ToStr() + ".png"
        m.top.findNode("tapeTracking").translation = [0,(m.tapeFrame * 37) mod 720]
    else if m.tapeCueing and m.vodReady and m.video.state = "playing"
        m.tapeCueing = false
        m.top.findNode("tapeEffect").visible = false
        m.tapeClock.Mark()
    end if
    if m.top.findNode("tapeInfo").visible
        drawTapeTransport()
        if not m.tapeSearching and not m.tapeCueing and m.video.state = "playing" and m.tapeClock.TotalMilliseconds() > 5000
            m.top.findNode("tapeInfo").visible = false
        end if
    end if
end sub

function tapeTransportKey(key as string) as boolean
    if m.tapeInitialized <> true or not m.vodPlaying or m.vodOpen then return false
    if key = "fastforward" or key = "rewind"
        if not m.vodReady and not m.tapeSearching then return true
        direction = 1
        if key = "rewind" then direction = -1
        if not m.tapeSearching
            m.tapeDestination = tapeSourcePosition()
            m.tapeWasPaused = m.video.state = "paused"
            m.video.control = "pause"
            m.tapeSpeed = direction * 4
            m.tapeSearching = true
        else if m.tapeSpeed * direction > 0
            m.tapeSpeed = m.tapeSpeed * 2
            if Abs(m.tapeSpeed) > 32 then m.tapeSpeed = direction * 4
        else
            m.tapeSpeed = direction * 4
        end if
        m.tapeTickClock.Mark()
        m.top.findNode("tapeEffect").visible = true
        showTapeTransport()
        return true
    end if
    if m.tapeSearching
        if key = "back"
            hideTapeTransport()
            if not m.tapeWasPaused then m.video.control = "resume"
        else if key = "play" or key = "OK"
            destination = m.tapeDestination
            m.tapeSearching = false
            m.tapeCueing = true
            startOnDemand(m.vodItem, destination)
            showTapeTransport()
        end if
        return true
    end if
    if key = "left" or key = "right" or key = "replay"
        delta = 10
        if key = "left" or key = "replay" then delta = -10
        destination = tapeSourcePosition() + delta
        if destination < 0 then destination = 0
        if destination > m.vodItem.duration - 1 then destination = m.vodItem.duration - 1
        m.tapeCueing = true
        m.top.findNode("tapeEffect").visible = true
        startOnDemand(m.vodItem, destination)
        showTapeTransport()
        return true
    end if
    if key = "up" or key = "down"
        showTapeTransport()
        return true
    end if
    if key = "play" then showTapeTransport()
    return false
end function
