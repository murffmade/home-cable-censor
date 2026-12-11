sub openDemandBrowser()
    saveTapePosition()
    hideBanner()
    m.demandBrowsing = true
    m.demandLevel = "channels"
    m.demandRow = 0
    m.demandChannelRow = 0
    m.demandChannels = []
    for each channel in m.channels
        if channel.type <> "antenna" and channel.type <> "weather" and channel.adultLocked <> true
            m.demandChannels.Push(channel)
        end if
    end for
    m.vodOpen = true
    m.vodData = invalid
    m.video.mute = true
    m.top.findNode("onDemandPage").visible = true
    drawDemandBrowser()
end sub

sub drawDemandBrowser()
    m.top.findNode("vodDeck").visible = false
    m.top.findNode("vodStatus").visible = false
    m.top.findNode("vodMeta").text = "CHOOSE A CHANNEL"
    m.top.findNode("vodTitle").text = "On Demand"
    m.top.findNode("vodDescription").text = "Browse each channel's movies and series. Live TV is always one Back away."
    m.top.findNode("vodPoster").uri = ""
    rows = m.demandChannels
    if m.demandLevel = "titles"
        rows = m.demandItems
        m.top.findNode("vodTitle").text = m.demandChannel.name
        m.top.findNode("vodMeta").text = rows.Count().ToStr() + " MOVIES & SERIES"
        m.top.findNode("vodDescription").text = "No titles yet. Add movies or series to this channel in Channel Control."
        if rows.Count() > 0
            item = rows[m.demandRow]
            m.top.findNode("vodDescription").text = item.title
            uri = item.posterUrl
            if uri <> "" and uri.Left(1) = "/" then uri = m.base + uri
            m.top.findNode("vodPoster").uri = uri
        end if
    end if
    group = m.top.findNode("vodRows")
    group.translation = [386,300]
    group.removeChildrenIndex(group.getChildCount(), 0)
    first = Int(m.demandRow / 6) * 6
    for i = first to first + 5
        if i >= rows.Count() then exit for
        ink = "0xf4efe2ff"
        color = "0x19344cff"
        if i = m.demandRow
            color = "0xebcc68ff"
            ink = "0x0b1827ff"
        end if
        title = rows[i].title
        if m.demandLevel = "channels" then title = rows[i].number.ToStr() + " / " + rows[i].name
        guideRect(group, 0, (i-first)*55, 790, 49, color)
        guideLabel(group, title, 14, (i-first)*55+7, 762, 36, 21, ink)
    end for
    m.top.findNode("vodHelp").text = "↑↓ BROWSE   OK CHOOSE   BACK LIVE TV GUIDE"
    if m.demandLevel = "titles" then m.top.findNode("vodHelp").text = "↑↓ BROWSE   OK VIEW OPTIONS   BACK CHANNELS"
end sub

function demandBrowserKey(key as string) as boolean
    if m.demandBrowsing <> true or not m.vodOpen then return false
    if m.demandLevel = "details" then return false
    if key = "back"
        m.vodDetails.control = "stop"
        if m.demandLevel <> "channels"
            m.demandLevel = "channels"
            m.demandRow = m.demandChannelRow
            drawDemandBrowser()
        else
            if m.vodPlaying then returnToLive()
            m.demandBrowsing = false
            m.vodOpen = false
            m.top.findNode("onDemandPage").visible = false
            m.video.mute = false
            showGuide()
        end if
        return true
    end if
    if m.demandLevel = "loading" then return true
    rows = m.demandChannels
    if m.demandLevel = "titles" then rows = m.demandItems
    if rows.Count() = 0 then return true
    if key = "up" then m.demandRow = (m.demandRow + rows.Count() - 1) mod rows.Count()
    if key = "down" then m.demandRow = (m.demandRow + 1) mod rows.Count()
    if key = "OK"
        m.vodDetails.control = "stop"
        if m.demandLevel = "channels"
            m.demandChannelRow = m.demandRow
            m.demandChannel = rows[m.demandRow]
            m.demandLevel = "loading"
            m.vodDetails.url = m.base + "/api/on-demand/channels?channelId=" + m.demandChannel.id.EncodeUriComponent()
            m.top.findNode("vodDescription").text = "Loading titles…"
        else
            m.demandTitleRow = m.demandRow
            m.vodRequestedId = rows[m.demandRow].id
            m.demandLevel = "details"
            m.vodData = invalid
            m.vodDetails.url = m.base + "/api/on-demand?id=" + m.vodRequestedId.EncodeUriComponent() + "&channelId=" + m.demandChannel.id.EncodeUriComponent()
            m.top.findNode("vodDescription").text = "Loading details…"
        end if
        m.vodDetails.control = "run"
        return true
    end if
    drawDemandBrowser()
    return true
end function

sub demandBackToTitles()
    m.demandLevel = "titles"
    m.demandRow = m.demandTitleRow
    m.vodData = invalid
    drawDemandBrowser()
end sub
