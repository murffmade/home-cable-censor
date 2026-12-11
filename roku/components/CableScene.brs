sub init()
    initGuide()
    initNetworkGraphics()
    m.guide = m.top.findNode("guide")
    m.status = m.top.findNode("status")
    m.video = m.top.findNode("video")
    initAntenna()
    m.feed = m.top.findNode("feed")
    m.playback = m.top.findNode("playback")
    m.release = m.top.findNode("release")
    m.playback.observeField("result", "onPlayback")
    stamp = CreateObject("roDateTime")
    m.clientId = "roku-" + stamp.AsSeconds().ToStr() + "-" + Rnd(1000000).ToStr()
    m.requestNumber = 0
    m.pendingRequestKey = ""
    m.poll = m.top.findNode("poll")
    m.banner = m.top.findNode("banner")
    m.bannerTimer = m.top.findNode("bannerTimer")
    m.bannerTimer.observeField("fire", "fadeBanner")
    m.bannerFadeTimer = m.top.findNode("bannerFadeTimer")
    m.bannerFadeTimer.observeField("fire", "stepBannerFade")
    m.bannerPinned = false
    initOnDemand()
    initTuning()
    initParentalControls()
    initAdultControls()
    m.channels = []
    m.watching = false
    m.guideOpen = true
    m.autoTune = true
    m.settingsOpen = false
    m.savedChannel = ""
    m.captionPreference = ""
    m.tunedId = ""
    m.slotKey = ""
    m.subtitleSignature = ""
    m.playbackError = ""
    m.base = ""
    m.feed.observeField("result", "onFeed")
    m.video.observeField("state", "onVideoState")
    m.poll.observeField("fire", "refresh")
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    if registry.Exists("server") then m.base = registry.Read("server")
    if registry.Exists("channel") then m.savedChannel = registry.Read("channel")
    if registry.Exists("captions") then m.captionPreference = registry.Read("captions")
    initServerConnection()
    initRemoteAccess()
    m.top.setFocus(true)
    if m.base = ""
        findServer()
        m.poll.control = "start"
    else if m.base.Left(8) = "https://" and m.remoteToken = ""
        remoteSignIn()
    else
        refresh()
        m.poll.control = "start"
    end if
end sub

sub settings()
    m.discovery.control = "stop"
    m.settingsOpen = true
    m.poll.control = "stop"
    dialog = CreateObject("roSGNode", "KeyboardDialog")
    dialog.title = "Windows server URL (http://192.168.x.x:8791)"
    dialog.text = m.base
    dialog.buttons = ["Connect to fork", "Connection help", "Parental controls", "Cancel", "Remote access disabled", "On Demand"]
    dialog.observeField("buttonSelected", "onSettings")
    m.top.dialog = dialog
end sub

sub onSettings()
    dialog = m.top.dialog
    if dialog.buttonSelected = 5
        dialog.close = true
        m.settingsOpen = false
        m.poll.control = "start"
        openDemandBrowser()
        return
    end if
    if dialog.buttonSelected = 4
        dialog.close = true
        remoteSignIn()
        return
    end if
    if dialog.buttonSelected = 2
        dialog.close = true
        m.settingsOpen = false
        m.poll.control = "start"
        parentalSettings()
        return
    end if
    if dialog.buttonSelected = 0
        value = dialog.text.Trim()
        if value.Right(1) = "/" then value = value.Left(Len(value) - 1)
        if value.Left(7) <> "http://" or value.Right(5) <> ":8791"
            dialog.title = "Include http:// and the port, such as :8791"
            return
        end if
        if value <> m.base
            m.remoteToken = ""
            applyRemoteToken()
            m.serverId = ""
            releaseVideo()
            m.slotKey = ""
            m.pendingRequestKey = ""
            guideGoNow()
            m.loadedStart = 0
        end if
        m.base = value
        registry = CreateObject("roRegistrySection", "HomeCableCensor")
        registry.Write("server", m.base)
        registry.Write("serverId", m.serverId)
        registry.Flush()
    end if
    dialog.close = true
    m.settingsOpen = false
    m.top.setFocus(true)
    if dialog.buttonSelected = 1
        findServer(true)
        m.poll.control = "start"
        return
    end if
    if m.base <> ""
        refresh()
        m.poll.control = "start"
    end if
end sub

sub refresh()
    if m.discovery.state = "run" then return
    if m.base = ""
        findServer()
        return
    end if
    if m.feed.state = "run" then return
    m.feed.control = "stop"
    m.feed.url = m.base + "/api/guide?grid=1"
    if m.isRokuTV then m.feed.url = m.feed.url + "&device=roku-tv"
    if m.windowStart > 0 then m.feed.url = m.feed.url + "&start=" + m.windowStart.ToStr()
    m.feed.control = "run"
end sub

sub onFeed()
    result = m.feed.result
    if result = invalid then return
    if result.error <> invalid
        m.status.text = result.error
        if result.httpStatus = 401 and m.base.Left(8) = "https://"
            m.remoteToken = ""
            applyRemoteToken()
            remoteSignIn()
            return
        end if
        if m.base.Left(8) = "https://" then return
        findServer()
        return
    end if
    if result.channels = invalid then return
    if result.windowStart = invalid
        m.status.text = "Update and restart Home Cable on your Windows PC to load the new guide."
        return
    end if
    if m.settingsOpen then return
    if result.serverId <> invalid and result.serverId <> m.serverId
        m.serverId = result.serverId
        registry = CreateObject("roRegistrySection", "HomeCableCensor")
        registry.Write("serverId", m.serverId)
        registry.Flush()
    end if
    focusedId = ""
    if m.focusRow >= 0 and m.focusRow < m.channels.Count() then focusedId = m.channels[m.focusRow].id
    m.channels = protectAdultChannels(parentalChannels(result.channels, m.parentUnlocked), m.adultUnlocked)
    enforceAdultAccess()
    m.now = result.now
    m.networkClock.Mark()
    m.loadedStart = result.windowStart
    if m.windowStart = 0 then m.windowStart = result.windowStart
    if m.focusTime = 0 then m.focusTime = m.now
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = focusedId then m.focusRow = i
    end for
    if m.focusRow >= m.channels.Count() then m.focusRow = m.channels.Count() - 1
    if m.focusRow < 0 then m.focusRow = 0
    if not m.followNow and m.focusTime < m.now then guideGoNow()
    if m.followNow
        m.focusTime = m.now
        currentStart = Int(m.now / 1800#) * 1800
        if m.windowStart <> currentStart then m.windowStart = currentStart
    end if
    m.status.text = "LIVE GRID / SELECT A PROGRAM TO EXPLORE"
    if m.channels.Count() = 0 then m.status.text = "Add channels in Channel Control on your Windows PC."
    if m.autoTune
        first = invalid
        for each channel in m.channels
            if channel.slots.Count() > 0 and channel.type <> "antenna"
                if first = invalid then first = channel
                if channel.id = m.savedChannel then first = channel
            end if
        end for
        if first <> invalid
            m.autoTune = false
            m.tunedId = first.id
            m.watching = true
            m.guideOpen = true
            for i = 0 to m.channels.Count() - 1
                if m.channels[i].id = first.id then m.focusRow = i
            end for
        end if
    end if
    if m.watching and not m.vodPlaying
        found = false
        for each channel in m.channels
            if channel.id = m.tunedId
                found = true
                playChannel(channel)
            end if
        end for
        if not found
            m.watching = false
            m.slotKey = ""
            m.video.control = "stop"
            releaseVideo()
            showGuide()
        end if
    end if
    if m.guideOpen then drawGuide()
    applyView()
    if m.loadedStart <> m.windowStart then refresh()
end sub

sub onSelected()
    if m.focusRow < 0 or m.focusRow >= m.channels.Count() then return
    selected = m.channels[m.focusRow]
    if selected.adultLocked = true
        m.tunedId = selected.id
        m.watching = true
        m.guideOpen = false
        m.autoTune = false
        playChannel(selected)
        applyView()
        beginAdultPin("unlock")
        return
    end if
    if selected.type = "antenna"
        confirmAntennaChannel(selected)
        return
    end if
    if selected.slots.Count() = 0
        m.status.text = "This channel is off air. Add content in Channel Control on your PC."
        return
    end if
    slot = focusedProgram()
    if slot <> invalid
        if slot.start > m.now
            dialog = CreateObject("roSGNode", "Dialog")
            m.futureChannelId = selected.id
            dialog.title = slot.title
            dialog.message = "Starts at " + guideTime(slot.start) + ". This is a live channel. Tune in to what's on now?"
            dialog.buttons = ["Watch channel live", "Keep browsing"]
            dialog.observeField("buttonSelected", "onFutureChoice")
            m.top.dialog = dialog
            return
        end if
    end if
    watchFocusedChannel()
end sub

sub onFutureChoice()
    dialog = m.top.dialog
    choice = dialog.buttonSelected
    dialog.close = true
    if choice = 0
        for i = 0 to m.channels.Count() - 1
            if m.channels[i].id = m.futureChannelId
                m.focusRow = i
                watchFocusedChannel()
                return
            end if
        end for
        m.status.text = "That channel is no longer available."
    end if
end sub

sub watchFocusedChannel()
    selected = m.channels[m.focusRow]
    if selected.type = "antenna"
        confirmAntennaChannel(selected)
        return
    end if
    m.slotKey = ""
    m.playbackError = ""
    m.tunedId = selected.id
    m.watching = true
    m.autoTune = false
    m.guideOpen = false
    applyView()
    refresh()
end sub

sub playChannel(channel as object)
    if channel.adultLocked = true
        showAdultSnow(channel)
        return
    end if
    m.adultSnow = false
    paintTuning()
    if channel.type = "antenna" then return
    if m.graphicsChannelId <> channel.id
        m.graphicsChannelId = channel.id
        m.graphicsPendingTune = true
        m.graphicsTunedAt = invalid
    end if
    m.channelGraphics = channel.graphics
    paintNetworkGraphics()
    if channel.slots.Count() = 0
        m.watching = false
        m.slotKey = ""
        m.video.control = "stop"
        releaseVideo()
        showGuide()
        m.status.text = "This channel is off air. Choose another channel below."
        return
    end if
    slot = channel.slots[0]
    m.bannerSlot = slot
    updateBannerArtwork()
    m.top.findNode("bannerTitle").text = slot.title
    key = channel.id + ":" + slot.id + ":" + slot.start.ToStr()
    subtitleSignature = ""
    if slot.subtitleTracks <> invalid then subtitleSignature = FormatJson(slot.subtitleTracks)
    if key = m.slotKey and subtitleSignature = m.subtitleSignature then return
    m.slotKey = key
    m.subtitleSignature = subtitleSignature
    m.pendingChannel = channel
    m.pendingSlot = slot
    m.requestNumber = m.requestNumber + 1
    m.pendingRequestKey = m.requestNumber.ToStr() + ":" + key
    m.playback.control = "stop"
    m.playback.url = m.base + "/api/playback"
    payload = {}
    payload["itemId"] = slot.id
    payload["offset"] = slot.offset
    payload["clientId"] = m.clientId
    payload["requestKey"] = m.pendingRequestKey
    m.playback.payload = FormatJson(payload)
    m.playbackError = ""
    m.playback.control = "run"
    setTuning(false)
    setTuning(true)
    m.top.findNode("bannerChannel").text = channel.number.ToStr() + " / " + channel.name + "   TUNING IN"
    if not m.guideOpen then m.banner.visible = true
end sub

sub onPlayback()
    result = m.playback.result
    if result = invalid then return
    if result.requestKey <> m.pendingRequestKey then return
    if m.adultSnow then return
    if m.vodPlaying
        onDemandPlayback(result)
        return
    end if
    if result.error <> invalid
        setTuning(false)
        m.watching = false
        m.slotKey = ""
        showGuide()
        m.playbackError = result.error
        m.status.text = m.playbackError
        return
    end if
    slot = m.pendingSlot
    channel = m.pendingChannel
    content = CreateObject("roSGNode", "ContentNode")
    content.title = slot.title
    content.url = result.url
    if result.url.Left(1) = "/" then content.url = m.base + result.url
    content.streamFormat = result.format
    authorizeVideo(content)
    content.playStart = Int(result.position)
    if slot.description <> invalid then content.description = slot.description
    tracks = []
    if result.subtitleTracks <> invalid
        for each track in result.subtitleTracks
            tracks.Push({ Language: track.language, Description: track.label, TrackName: m.base + track.rokuUrl })
        end for
    end if
    content.SubtitleTracks = tracks
    m.video.control = "stop"
    m.video.content = content
    applyView()
    m.video.control = "play"
    if channel.id <> m.savedChannel
        registry = CreateObject("roRegistrySection", "HomeCableCensor")
        registry.Write("channel", channel.id)
        registry.Flush()
        m.savedChannel = channel.id
    end if
    m.top.findNode("bannerChannel").text = channel.number.ToStr() + " / " + channel.name + "   LIVE"
    m.top.findNode("bannerTitle").text = slot.title
    if not m.guideOpen
        showBanner(m.bannerPinned)
    end if
end sub

sub releaseVideo()
    m.adultSnow = false
    setTuning(false)
    m.graphicsChannelId = ""
    m.graphicsTunedAt = invalid
    m.pendingRequestKey = ""
    m.playback.control = "stop"
    if m.base = "" then return
    m.release.control = "stop"
    m.release.url = m.base + "/api/playback/release"
    payload = {}
    payload["clientId"] = m.clientId
    m.release.payload = FormatJson(payload)
    m.release.control = "run"
end sub

sub onVideoState()
    if m.video.state = "buffering" then setTuning(true)
    if m.video.state = "playing" or m.video.state = "paused" or m.video.state = "error" then setTuning(false)
    if m.vodPlaying and m.video.state = "paused" then saveTapePosition()
    if m.vodPlaying and (m.video.state = "finished" or m.video.state = "error")
        finishOnDemand()
        return
    end if
    if m.video.state = "playing"
        if m.graphicsPendingTune
            m.graphicsTunedAt = m.now + m.networkClock.TotalMilliseconds() / 1000#
            m.graphicsPendingTune = false
        end if
        applyCaptionPreference()
    else if m.video.state = "error"
        m.watching = false
        m.slotKey = ""
        m.video.control = "stop"
        releaseVideo()
        showGuide()
        m.playbackError = "Video error " + m.video.errorCode.ToStr() + ": " + m.video.errorMsg
        m.status.text = m.playbackError
        print "HOME CABLE PLAYBACK ERROR: "; m.playbackError
    else if m.video.state = "finished"
        ' The schedule, rather than the player, decides which tape comes next.
        refresh()
    end if
end sub

sub applyCaptionPreference()
    if m.captionPreference = "off"
        m.video.globalCaptionMode = "Off"
    else if m.captionPreference <> ""
        m.video.globalCaptionMode = "On"
        for each track in m.video.availableSubtitleTracks
            if track.Language = m.captionPreference
                m.video.subtitleTrack = track.TrackName
                exit for
            end if
        end for
    end if
end sub

sub captionMenu()
    m.captionTracks = m.video.availableSubtitleTracks
    labels = ["Off"]
    for each track in m.captionTracks
        label = track.Description
        if label = invalid or label = "" then label = track.Language
        if label = invalid or label = "" then label = "Subtitle track"
        labels.Push(label)
    end for
    dialog = CreateObject("roSGNode", "Dialog")
    dialog.title = "Subtitles"
    dialog.message = "Choose a subtitle language. Add subtitle files in Tape Library > Edit details on your PC."
    dialog.buttons = labels
    dialog.observeField("buttonSelected", "onCaptionChoice")
    m.top.dialog = dialog
end sub

sub onCaptionChoice()
    dialog = m.top.dialog
    index = dialog.buttonSelected
    if index = 0
        m.captionPreference = "off"
        m.video.globalCaptionMode = "Off"
    else if index > 0 and index <= m.captionTracks.Count()
        track = m.captionTracks[index - 1]
        m.captionPreference = track.Language
        m.video.subtitleTrack = track.TrackName
        m.video.globalCaptionMode = "On"
    end if
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    registry.Write("captions", m.captionPreference)
    registry.Flush()
    dialog.close = true
end sub

sub showGuide()
    m.guideOpen = true
    guideGoNow()
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = m.tunedId then m.focusRow = i
    end for
    drawGuide()
    applyView()
    m.top.setFocus(true)
end sub

sub applyView()
    paintTuning()
    m.guide.visible = m.guideOpen
    m.video.visible = m.watching
    if m.guideOpen
        m.video.translation = [880, 90]
        m.video.width = 352
        m.video.height = 198
        hideBanner()
    else
        m.video.translation = [0, 0]
        m.video.width = 1280
        m.video.height = 720
        if not hasOpenDialog() then m.top.setFocus(true)
    end if
end sub

function hasOpenDialog() as boolean
    if m.top.dialog = invalid then return false
    return not m.top.dialog.close
end function

sub hideBanner()
    m.bannerTimer.control = "stop"
    m.bannerFadeTimer.control = "stop"
    m.bannerPinned = false
    m.banner.visible = false
    m.banner.opacity = 1
    m.artFocused = false
    m.top.findNode("bannerArtFocus").color = "0x39506aff"
end sub

sub showBanner(pinned = false as boolean)
    m.bannerTimer.control = "stop"
    m.bannerFadeTimer.control = "stop"
    m.bannerPinned = pinned
    m.banner.visible = true
    m.banner.opacity = 1
    updateBannerArtwork()
    m.bannerTimer.control = "start"
end sub

sub fadeBanner()
    if m.banner.visible then m.bannerFadeTimer.control = "start"
end sub

sub stepBannerFade()
    alpha = m.banner.opacity - 0.125
    if alpha <= 0
        hideBanner()
    else
        m.banner.opacity = alpha
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if parentalKey(key) then return true
    if m.settingsOpen then return false
    if hasOpenDialog() then return false
    if m.adultSnow and key = "OK" and not m.guideOpen
        beginAdultPin("unlock")
        return true
    end if
    if not m.guideOpen and m.banner.visible then showBanner(m.bannerPinned)
    if onDemandKey(key) then return true
    if m.guideOpen
        if guideKey(key) then return true
    end if
    if key = "options"
        if m.guideOpen
            settings()
        else
            captionMenu()
        end if
        return true
    end if
    if m.watching
        if key = "back"
            if m.guideOpen
                m.guideOpen = false
                applyView()
            else if m.banner.visible
                hideBanner()
            else
                showGuide()
            end if
            return true
        end if
        if m.guideOpen then return false
        if key = "OK"
            if m.banner.visible and m.artFocused
                openOnDemand()
                return true
            end if
            showGuide()
            return true
        end if
        if key = "up" or key = "down"
            m.artFocused = false
            m.top.findNode("bannerArtFocus").color = "0x39506aff"
            if not m.banner.visible
                showBanner(true)
                return true
            end if
            showBanner(true)
            index = 0
            for i = 0 to m.channels.Count() - 1
                if m.channels[i].id = m.tunedId then index = i
            end for
            if key = "up" then index = index + 1 else index = index - 1
            if index < 0 then index = m.channels.Count() - 1
            if index >= m.channels.Count() then index = 0
            if m.channels.Count() > 0
                if m.channels[index].type = "antenna"
                    confirmAntennaChannel(m.channels[index])
                    return true
                end if
                m.tunedId = m.channels[index].id
                m.slotKey = ""
                refresh()
            end if
            return true
        end if
        ' A linear broadcast does not pause or seek independently of the clock.
        if key = "play" or key = "rewind" or key = "fastforward" then return true
    end if
    return false
end function
