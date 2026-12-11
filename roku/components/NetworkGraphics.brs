sub initNetworkGraphics()
    m.networkGraphics = m.top.findNode("networkGraphics")
    m.networkClock = CreateObject("roTimespan")
    m.channelGraphics = invalid
    m.graphicsChannelId = ""
    m.graphicsTunedAt = invalid
    m.graphicsPendingTune = false
    m.animatedLogo = invalid
    m.animatedLogoAttempted = false
    m.logoAnimationRunning = false
    timer = m.top.findNode("graphicsTimer")
    timer.observeField("fire", "paintNetworkGraphics")
    timer.control = "start"
end sub

function graphicsOpacity(windows as object, now as double, fade as double) as double
    alpha = 0#
    for each interval in windows
        if now >= interval[0] and now < interval[1]
            value = 1#
            if fade > 0
                value = (now - interval[0]) / fade
                tail = (interval[1] - now) / fade
                if tail < value then value = tail
                if value > 1 then value = 1#
                if value < 0 then value = 0#
            end if
            if value > alpha then alpha = value
        end if
    end for
    return alpha
end function

sub paintNetworkGraphics()
    config = m.channelGraphics
    if config = invalid or not m.watching
        pauseAnimatedLogo()
        m.networkGraphics.visible = false
        return
    end if
    m.networkGraphics.visible = m.video.state = "playing" or m.video.state = "buffering"
    if m.guideOpen
        m.networkGraphics.translation = [880,90]
        m.networkGraphics.scale = [0.275,0.275]
    else
        m.networkGraphics.translation = [0,0]
        m.networkGraphics.scale = [1,1]
    end if
    now = m.now + m.networkClock.TotalMilliseconds() / 1000#
    alpha = graphicsOpacity(config.windows, now, config.fadeSeconds) * config.opacity
    nextAlpha = graphicsOpacity(config.nextWindows, now, config.fadeSeconds) * config.opacity
    if config.tuneIn = true and m.graphicsTunedAt <> invalid
        joinWindows = [[m.graphicsTunedAt, m.graphicsTunedAt + config.tuneInSeconds]]
        joinAlpha = graphicsOpacity(joinWindows, now, config.fadeSeconds) * config.opacity
        if joinAlpha > alpha then alpha = joinAlpha
        if config.upNext = "with-logo" and config.nextTitle <> "" and joinAlpha > nextAlpha then nextAlpha = joinAlpha
    end if
    if nextAlpha > alpha then nextAlpha = alpha
    logo = m.top.findNode("networkLogo")
    logo.opacity = alpha
    nextGroup = m.top.findNode("networkNext")
    nextGroup.opacity = nextAlpha
    width = 1280 * config.size / 100
    height = width * 0.5625
    margin = 1280 * config.margin / 100
    x = 1280 - margin - width
    y = 720 - margin - height
    left = Instr(1, config.corner, "left") > 0
    if left then x = margin
    if Instr(1, config.corner, "top") > 0 then y = margin
    logo.translation = [x,y]
    image = m.top.findNode("networkLogoImage")
    text = m.top.findNode("networkLogoText")
    image.width = width
    image.height = height
    image.visible = config.logoUrl <> ""
    if image.visible
        uri = m.base + config.logoUrl
        if config.logoStillUrl <> invalid then uri = m.base + config.logoStillUrl
        if image.uri <> uri then image.uri = uri
    end if
    animated = config.logoAnimationUrl <> invalid
    if animated and not m.animatedLogoAttempted
        m.animatedLogoAttempted = true
        m.animatedLogo = CreateObject("roSGNode", "AnimatedImage")
        if m.animatedLogo <> invalid
            m.animatedLogo.loadWidth = 320
            m.animatedLogo.loadHeight = 180
            m.animatedLogo.loadDisplayMode = "scaleToFit"
            m.animatedLogo.mimeType = "video/webp"
            logo.appendChild(m.animatedLogo)
        end if
    end if
    if m.animatedLogo <> invalid
        m.animatedLogo.visible = animated
        if animated
            m.animatedLogo.width = width
            m.animatedLogo.height = height
            m.animatedLogo.loadingBitmapUri = image.uri
            m.animatedLogo.failedBitmapUri = image.uri
            image.visible = false
            animationUri = m.base + config.logoAnimationUrl
            if m.animatedLogo.uri <> animationUri
                m.animatedLogo.uri = animationUri
                m.animatedLogo.control = "pause"
                m.logoAnimationRunning = false
            end if
            if alpha > 0 and m.networkGraphics.visible
                if not m.logoAnimationRunning
                    m.animatedLogo.control = "loop"
                    m.logoAnimationRunning = true
                end if
            else
                pauseAnimatedLogo()
            end if
        else
            pauseAnimatedLogo()
            if m.animatedLogo.uri <> "" then m.animatedLogo.uri = ""
        end if
    end if
    text.visible = config.logoUrl = ""
    text.text = config.text
    text.width = width
    text.height = height
    nextX = x - 450
    align = "right"
    if left
        nextX = x + width + 20
        align = "left"
    end if
    nextGroup.translation = [nextX,y]
    tag = m.top.findNode("networkNextTag")
    title = m.top.findNode("networkNextTitle")
    tag.horizAlign = align
    title.horizAlign = align
    title.text = config.nextTitle
end sub

sub pauseAnimatedLogo()
    if m.animatedLogo <> invalid and m.logoAnimationRunning
        m.animatedLogo.control = "pause"
        m.logoAnimationRunning = false
    end if
end sub
