sub initOnDemand()
    initTapeTransport()
    m.demandBrowsing = false
    m.vodPlaying = false
    m.vodOpen = false
    m.artFocused = false
    m.bannerSlot = invalid
    m.vodData = invalid
    m.vodReady = false
    m.vodBookmarks = {}
    registry = CreateObject("roRegistrySection", "HomeCableCensorTapes")
    if registry.Exists("bookmarks")
        saved = ParseJson(registry.Read("bookmarks"), "d")
        if type(saved) = "roAssociativeArray" then m.vodBookmarks = saved
    end if
    m.top.findNode("bookmarkTimer").observeField("fire", "saveTapePosition")
    m.top.findNode("bookmarkTimer").control = "start"
    m.vodDetails = m.top.findNode("vodDetails")
    m.vodDetails.observeField("result", "onDemandDetails")
end sub

sub updateBannerArtwork()
    slot = m.bannerSlot
    available = false
    if slot <> invalid then available = slot.kind = "program"
    m.top.findNode("bannerArt").visible = available
    if not available then return
    uri = ""
    if slot.seriesPosterUrl <> invalid then uri = slot.seriesPosterUrl
    if uri = "" and slot.posterUrl <> invalid then uri = slot.posterUrl
    if uri <> "" and uri.Left(1) = "/" then uri = m.base + uri
    poster = m.top.findNode("bannerPoster")
    poster.uri = uri
    poster.visible = uri <> ""
end sub

sub openOnDemand()
    m.demandBrowsing = false
    if m.adultSnow then return
    if m.bannerSlot = invalid then return
    hideBanner()
    m.vodOpen = true
    m.vodData = invalid
    m.vodLevel = "seasons"
    m.vodRow = 0
    m.vodDetails.control = "stop"
    encoded = m.bannerSlot.id.EncodeUriComponent()
    m.vodRequestedId = m.bannerSlot.id
    m.vodDetails.url = m.base + "/api/on-demand?id=" + encoded
    m.vodDetails.control = "run"
    m.top.findNode("onDemandPage").visible = true
    m.top.findNode("vodTitle").text = "Loading program…"
    m.top.findNode("vodDescription").text = ""
    m.top.findNode("vodRows").removeChildrenIndex(m.top.findNode("vodRows").getChildCount(), 0)
    m.top.findNode("vodPoster").uri = ""
    m.top.findNode("vodHelp").text = "BACK RETURN TO LIVE TV"
    m.video.mute = true
    paintTuning()
end sub

sub onDemandDetails()
    if not m.vodOpen then return
    data = m.vodDetails.result
    if data = invalid then return
    if data.error <> invalid
        m.top.findNode("vodTitle").text = "Program unavailable"
        m.top.findNode("vodDescription").text = data.error
        return
    end if
    if m.demandBrowsing = true and m.demandLevel = "loading"
        if data.channelId <> m.demandChannel.id then return
        m.demandItems = data.items
        m.demandRow = 0
        m.demandLevel = "titles"
        drawDemandBrowser()
        return
    end if
    if data.requestedId <> m.vodRequestedId then return
    sharedItems = []
    if data.type = "movie" then sharedItems.Push(data.item)
    if data.type = "series"
        for each season in data.seasons
            for each episode in season.episodes
                sharedItems.Push(episode)
            end for
        end for
    end if
    for each item in sharedItems
        if item.resumePosition <> invalid and item.resumeKnown <> false
            m.vodBookmarks[item.id] = {position:item.resumePosition,updated:0}
        end if
    end for
    m.vodData = data
    m.vodLevel = "tape"
    if data.type = "movie" then m.vodItem = data.item
    m.vodSeason = 0
    m.vodRow = 0
    if data.type = "series"
        m.vodLevel = "episodes"
        for i = 0 to data.seasons.Count() - 1
            if data.seasons[i].number = data.currentSeason then m.vodSeason = i
        end for
        episodes = data.seasons[m.vodSeason].episodes
        for i = 0 to episodes.Count() - 1
            if episodes[i].id = data.currentId then m.vodRow = i
        end for
    end if
    drawOnDemand()
end sub

function demandRows() as object
    if m.vodLevel = "tape"
        position = tapePosition(m.vodItem.id)
        playTitle = "Play"
        if position > 0 then playTitle = "Resume    /    " + tapeCounter(position)
        return [{title:playTitle},{title:"Start Over"},{title:"Return to Live TV"}]
    end if
    if m.vodLevel = "seasons" then return m.vodData.seasons
    return m.vodData.seasons[m.vodSeason].episodes
end function

sub drawOnDemand()
    data = m.vodData
    if data = invalid then return
    m.top.findNode("vodTitle").text = data.title
    description = data.description
    m.top.findNode("vodMeta").text = "PERSONAL VIDEO LIBRARY"
    m.top.findNode("vodCounter").text = "PROGRESS   --:--:--"
    m.top.findNode("vodProgress").width = 0
    m.top.findNode("vodStatus").text = "SELECT A SEASON OR EPISODE"
    if m.vodLevel = "tape"
        item = m.vodItem
        m.top.findNode("vodTitle").text = item.title
        description = item.description
        position = tapePosition(item.id)
        m.top.findNode("vodMeta").text = Int(item.duration / 60).ToStr() + " MIN"
        if item.year <> invalid then m.top.findNode("vodMeta").text = item.year.ToStr() + " / " + Int(item.duration / 60).ToStr() + " MIN"
        m.top.findNode("vodCounter").text = "PROGRESS   " + tapeCounter(position) + " / " + tapeCounter(item.duration)
        m.top.findNode("vodStatus").text = "Your progress is saved automatically."
        if position > 0 then m.top.findNode("vodStatus").text = "Continue where you left off, or start from the beginning."
        if item.duration > 0 then m.top.findNode("vodProgress").width = 790 * position / item.duration
    end if
    if data.type = "series" and m.vodLevel = "episodes"
        m.top.findNode("vodTitle").text = data.title + " / " + data.seasons[m.vodSeason].title
        description = data.seasons[m.vodSeason].episodes[m.vodRow].description
    end if
    m.top.findNode("vodDescription").text = description
    uri = data.posterUrl
    if uri <> "" and uri.Left(1) = "/" then uri = m.base + uri
    m.top.findNode("vodPoster").uri = uri
    rows = demandRows()
    group = m.top.findNode("vodRows")
    group.translation = [386,300]
    m.top.findNode("vodDeck").visible = m.vodLevel = "tape"
    m.top.findNode("vodStatus").visible = m.vodLevel = "tape"
    if m.vodLevel = "tape" then group.translation = [386,338]
    group.removeChildrenIndex(group.getChildCount(), 0)
    first = Int(m.vodRow / 6) * 6
    for i = first to first + 5
        if i >= rows.Count() then exit for
        row = CreateObject("roSGNode", "Group")
        row.translation = [0,(i - first) * 55]
        background = CreateObject("roSGNode", "Rectangle")
        background.width = 790
        background.height = 49
        background.color = "0x19344cff"
        if i = m.vodRow then background.color = "0xebcc68ff"
        row.appendChild(background)
        label = CreateObject("roSGNode", "Label")
        label.translation = [14,7]
        label.width = 762
        label.height = 36
        label.text = rows[i].title
        label.color = "0xf6f3e7ff"
        if i = m.vodRow then label.color = "0x0b1827ff"
        font = CreateObject("roSGNode", "Font")
        font.uri = "pkg:/fonts/Lato-Regular.ttf"
        font.size = 21
        label.font = font
        row.appendChild(label)
        group.appendChild(row)
    end for
    help = "↑↓ SELECT   OK CHOOSE   BACK RETURN"
    if data.type = "series" and m.vodLevel <> "tape"
        help = "↑↓ SELECT   OK WATCH EPISODE   ← SEASONS   BACK SEASONS / LIVE TV"
        if m.vodLevel = "seasons" then help = "↑↓ SELECT SEASON   OK EPISODES   BACK LIVE TV"
        if m.vodLevel = "episodes" then help = "↑↓ SELECT EPISODE   OK VIEW OPTIONS   ← SEASONS   BACK SEASONS"
    end if
    m.top.findNode("vodHelp").text = help
end sub

sub startOnDemand(item as object, offset = 0 as double)
    saveTapePosition()
    m.vodRequestedOffset = offset
    m.vodReady = false
    m.vodItem = item
    m.vodPlaying = true
    m.vodOpen = false
    m.guideOpen = false
    m.channelGraphics = invalid
    m.networkGraphics.visible = false
    m.top.findNode("onDemandPage").visible = false
    hideBanner()
    m.video.control = "stop"
    m.video.mute = false
    m.requestNumber++
    m.pendingRequestKey = "vod:" + m.requestNumber.ToStr()
    payload = {itemId:item.id,offset:offset,clientId:m.clientId,requestKey:m.pendingRequestKey,onDemand:true}
    m.playback.control = "stop"
    m.playback.url = m.base + "/api/playback"
    m.playback.payload = FormatJson(payload)
    m.playback.control = "run"
    setTuning(false)
    setTuning(true)
end sub

sub onDemandPlayback(result as object)
    if result.error <> invalid
        finishOnDemand()
        m.top.findNode("vodDescription").text = result.error
        return
    end if
    m.censorSkipScenes = result.skipScenes
    m.vodCensored = result.censored
    content = CreateObject("roSGNode", "ContentNode")
    content.title = m.vodItem.title
    content.url = result.url
    if content.url.Left(1) = "/" then content.url = m.base + content.url
    content.streamFormat = result.format
    authorizeVideo(content)
    content.playStart = Int(result.position)
    m.vodTimestampBase = result.timestampBase
    if m.vodTimestampBase = invalid then m.vodTimestampBase = 0
    tracks = []
    if result.subtitleTracks <> invalid
        for each track in result.subtitleTracks
            tracks.Push({Language:track.language,Description:track.label,TrackName:m.base + track.rokuUrl})
        end for
    end if
    content.SubtitleTracks = tracks
    m.video.content = content
    m.watching = true
    applyView()
    m.video.control = "play"
    m.vodReady = true
    showTapeTransport()
end sub

sub finishOnDemand()
    hideTapeTransport()
    setTuning(false)
    saveTapePosition()
    m.vodReady = false
    m.pendingRequestKey = ""
    m.video.control = "stop"
    releaseVideo()
    m.vodOpen = true
    m.video.mute = false
    m.top.findNode("onDemandPage").visible = true
    drawOnDemand()
end sub

sub returnToLive()
    hideTapeTransport()
    m.demandBrowsing = false
    saveTapePosition()
    m.vodReady = false
    m.vodOpen = false
    m.vodPlaying = false
    m.vodDetails.control = "stop"
    m.top.findNode("onDemandPage").visible = false
    m.video.mute = false
    m.slotKey = ""
    m.watching = true
    m.guideOpen = false
    refresh()
end sub

function onDemandKey(key as string) as boolean
    if tapeTransportKey(key) then return true
    if demandBrowserKey(key) then return true
    if m.vodOpen
        if key = "back"
            if m.vodData <> invalid and m.vodData.type = "series" and m.vodLevel = "tape"
                m.vodLevel = "episodes"
                m.vodRow = m.vodEpisodeRow
                drawOnDemand()
            else if m.vodData <> invalid and m.vodData.type = "series" and m.vodLevel = "episodes"
                m.vodLevel = "seasons"
                m.vodRow = m.vodSeason
                drawOnDemand()
            else if m.demandBrowsing = true
                demandBackToTitles()
            else
                returnToLive()
            end if
        else if m.vodData <> invalid
            rows = demandRows()
            if key = "up" then m.vodRow = (m.vodRow + rows.Count() - 1) mod rows.Count()
            if key = "down" then m.vodRow = (m.vodRow + 1) mod rows.Count()
            if key = "left" and m.vodData.type = "series"
                m.vodLevel = "seasons"
                m.vodRow = m.vodSeason
            end if
            if key = "OK"
                if m.vodLevel = "tape"
                    if m.vodRow = 2
                        returnToLive()
                    else if m.vodRow = 1
                        m.vodBookmarks.Delete(m.vodItem.id)
                        persistTapePositions()
                        startOnDemand(m.vodItem, 0)
                    else
                        startOnDemand(m.vodItem, tapePosition(m.vodItem.id))
                    end if
                    return true
                else if m.vodLevel = "seasons"
                    m.vodSeason = m.vodRow
                    m.vodRow = 0
                    m.vodLevel = "episodes"
                else
                    m.vodEpisodeRow = m.vodRow
                    m.vodItem = rows[m.vodRow]
                    m.vodLevel = "tape"
                    m.vodRow = 0
                end if
            end if
            drawOnDemand()
        end if
        return true
    end if
    if m.vodPlaying
        if key = "back" or key = "OK"
            finishOnDemand()
        else if key = "options"
            captionMenu()
        else if key = "play"
            if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
        else if key = "left" or key = "rewind" or key = "right" or key = "fastforward"
            origin = m.video.position + m.vodTimestampBase
            if not m.vodReady and m.vodRequestedOffset <> invalid then origin = m.vodRequestedOffset
            target = origin + 30
            if key = "left" or key = "rewind" then target = origin - 30
            if target < 0 then target = 0
            if target > m.vodItem.duration - 1 then target = m.vodItem.duration - 1
            if target >= 0 then startOnDemand(m.vodItem, target)
        end if
        return true
    end if
    if not m.guideOpen and m.banner.visible
        if key = "right" and m.top.findNode("bannerArt").visible
            showBanner(true)
            m.artFocused = true
            m.top.findNode("bannerArtFocus").color = "0xebcc68ff"
            return true
        else if key = "left" and m.artFocused
            m.artFocused = false
            m.top.findNode("bannerArtFocus").color = "0x39506aff"
            return true
        end if
    end if
    return false
end function

function tapeCounter(seconds as double) as string
    whole = Int(seconds)
    hours = Int(whole / 3600)
    minutes = Int(whole / 60) mod 60
    secs = whole mod 60
    hh = StrI(hours).Trim()
    mm = StrI(minutes).Trim()
    ss = StrI(secs).Trim()
    if Len(hh) < 2 then hh = "0" + hh
    if Len(mm) < 2 then mm = "0" + mm
    if Len(ss) < 2 then ss = "0" + ss
    return hh + ":" + mm + ":" + ss
end function

function tapePosition(id as string) as double
    bookmark = m.vodBookmarks[id]
    if bookmark = invalid then return 0#
    return bookmark.position + 0#
end function

sub saveTapePosition()
    if not m.vodPlaying or not m.vodReady or m.vodOpen then return
    if m.video.state <> "playing" and m.video.state <> "paused" and m.video.state <> "finished" then return
    position = m.video.position + m.vodTimestampBase
    duration = m.vodItem.duration
    if m.video.state = "finished" or position >= duration - 15
        m.vodBookmarks.Delete(m.vodItem.id)
    else if position >= 5
        stamp = CreateObject("roDateTime")
        m.vodBookmarks[m.vodItem.id] = {position:position,updated:stamp.AsSeconds()}
    end if
    persistTapePositions()
    progressTask = m.top.findNode("progressSave")
    progressTask.control = "stop"
    progressTask.url = m.base + "/api/watch-progress"
    progressTask.payload = FormatJson({itemId:m.vodItem.id,position:position,completed:m.video.state="finished"})
    progressTask.control = "run"
end sub

sub persistTapePositions()
    while m.vodBookmarks.Count() > 60
        oldest = ""
        age = 2147483647
        for each id in m.vodBookmarks
            if m.vodBookmarks[id].updated < age
                age = m.vodBookmarks[id].updated
                oldest = id
            end if
        end for
        if oldest = "" then exit while
        m.vodBookmarks.Delete(oldest)
    end while
    registry = CreateObject("roRegistrySection", "HomeCableCensorTapes")
    registry.Write("bookmarks", FormatJson(m.vodBookmarks))
    registry.Flush()
end sub
