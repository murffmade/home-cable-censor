' A time-based EPG. The Scene owns focus so remote navigation never depends on
' rebuilding a list node, and refreshing listings does not reset the selection.
sub initGuide()
    m.grid = m.top.findNode("grid")
    m.focusRow = 0
    m.focusTime = 0
    m.windowStart = 0
    m.loadedStart = 0
    m.now = 0
    m.followNow = true
end sub

function guideTime(seconds as double) as string
    stamp = CreateObject("roDateTime")
    stamp.FromSeconds(Int(seconds))
    stamp.ToLocalTime()
    hour = stamp.GetHours()
    suffix = " AM"
    if hour >= 12 then suffix = " PM"
    hour = hour mod 12
    if hour = 0 then hour = 12
    minute = stamp.GetMinutes().ToStr()
    if Len(minute) = 1 then minute = "0" + minute
    return hour.ToStr() + ":" + minute + suffix
end function

function guideRect(parent as object, x as float, y as float, width as float, height as float, color as string) as object
    rect = parent.createChild("Rectangle")
    rect.translation = [x, y]
    rect.width = width
    rect.height = height
    rect.color = color
    return rect
end function

function guideLabel(parent as object, text as string, x as float, y as float, width as float, height as float, size as integer, color as string) as object
    label = parent.createChild("Label")
    label.translation = [x, y]
    label.width = width
    label.height = height
    label.text = text
    label.color = color
    font = CreateObject("roSGNode", "Font")
    font.uri = "pkg:/fonts/Lato-Regular.ttf"
    if size >= 23 then font.uri = "pkg:/fonts/Lato-Bold.ttf"
    font.size = size
    label.font = font
    return label
end function

function focusedProgram() as dynamic
    if m.focusRow < 0 or m.focusRow >= m.channels.Count() then return invalid
    channel = m.channels[m.focusRow]
    if channel.listings = invalid then return invalid
    for each slot in channel.listings
        if slot.start <= m.focusTime and slot.end > m.focusTime then return slot
    end for
    return invalid
end function

function guideDay(seconds as double) as string
    stamp = CreateObject("roDateTime")
    stamp.FromSeconds(Int(seconds))
    stamp.ToLocalTime()
    months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
    return months[stamp.GetMonth() - 1] + " " + stamp.GetDayOfMonth().ToStr()
end function

sub drawGuideDetails()
    m.top.findNode("guideClock").text = guideDay(m.now) + "  /  " + guideTime(m.now)
    if m.focusRow >= m.channels.Count() or m.channels.Count() = 0 then return
    channel = m.channels[m.focusRow]
    if channel.adultLocked = true
        m.top.findNode("guidePoster").uri = ""
        m.top.findNode("detailTag").text = channel.number.ToStr() + " / " + channel.name
        m.top.findNode("detailTitle").text = "Hidden channel / PIN required"
        m.top.findNode("detailMeta").text = "PROGRAM DETAILS HIDDEN"
        m.top.findNode("detailDescription").text = "Press OK to enter the hidden-channel PIN. Video remains snow until unlocked."
        return
    end if
    if channel.type = "antenna"
        m.top.findNode("guidePoster").uri = ""
        m.top.findNode("detailTag").text = "ANTENNA  /  " + channel.number + " " + channel.name
        m.top.findNode("detailTitle").text = channel.name
        m.top.findNode("detailMeta").text = "LOCAL BROADCAST  /  THIS TV ONLY"
        m.top.findNode("detailDescription").text = "Opens this TV's antenna player. Press Home and open Home Cable to return. Program listings are in the TV's Live TV guide."
        return
    end if
    slot = focusedProgram()
    posterUri = ""
    m.top.findNode("detailTag").text = channel.number.ToStr() + " / " + channel.name
    if slot = invalid
        m.top.findNode("guidePoster").uri = ""
        m.top.findNode("detailTitle").text = "No programming scheduled"
        m.top.findNode("detailMeta").text = "OFF AIR"
        m.top.findNode("detailDescription").text = "Add videos or link a folder to this channel in Channel Control on your PC."
        if m.loadedStart <> m.windowStart
            m.top.findNode("detailTitle").text = "Loading the guide…"
            m.top.findNode("detailMeta").text = guideTime(m.focusTime)
            m.top.findNode("detailDescription").text = "Your current channel keeps playing while the schedule loads."
        end if
        return
    end if
    m.top.findNode("detailTitle").text = slot.title
    state = "ON NOW"
    if slot.start > m.now then state = "UPCOMING"
    if slot.end <= m.now then state = "EARLIER"
    m.top.findNode("detailTag").text = state + "  /  " + channel.number.ToStr() + " " + channel.name
    meta = guideDay(slot.start) + "  /  " + guideTime(slot.start) + " – " + guideTime(slot.end)
    if slot.year <> invalid then meta = meta + "  •  " + slot.year.ToStr()
    meta = meta + "  •  " + Int(slot.duration / 60).ToStr() + " min"
    if slot.duration < 60 then meta = guideTime(slot.start) + " – " + guideTime(slot.end) + "  •  " + Int(slot.duration).ToStr() + " sec"
    if slot.contentRating <> invalid and slot.contentRating <> "" then meta = meta + "  •  " + slot.contentRating
    if slot.hasSubtitles = true then meta = meta + "  •  CC"
    m.top.findNode("detailMeta").text = meta
    description = "Join this channel live. The broadcast keeps running while you browse."
    if slot.description <> invalid and slot.description <> "" then description = slot.description
    if slot.genres <> invalid
        if slot.genres.Count() > 0 then description = slot.genres[0] + "  /  " + description
    end if
    if slot.kind = "commercial" then description = "COMMERCIAL  /  " + description
    if slot.kind = "bumper" then description = "STATION BUMPER  /  " + description
    m.top.findNode("detailDescription").text = Left(description, 240)
    if slot.posterUrl <> invalid and slot.posterUrl <> ""
        uri = slot.posterUrl
        if uri.Left(1) = "/" then uri = m.base + uri
        posterUri = uri
    end if
    if m.top.findNode("guidePoster").uri <> posterUri then m.top.findNode("guidePoster").uri = posterUri
end sub

sub drawGuide()
    if m.grid = invalid then return
    m.grid.removeChildrenIndex(m.grid.getChildCount(), 0)
    drawGuideDetails()
    m.top.findNode("previewLabel").visible = not m.watching
    caption = "LIVE PREVIEW / SELECT A CHANNEL"
    if m.watching
        for each channel in m.channels
            if channel.id = m.tunedId then caption = "WATCHING " + channel.number.ToStr() + " / " + channel.name
        end for
    end if
    m.top.findNode("previewCaption").text = caption
    guideRect(m.grid, 0, 0, 210, 34, "0x142d47ff")
    guideLabel(m.grid, "CHANNEL", 14, 6, 184, 24, 15, "0xb1c2d4ff")
    for column = 0 to 2
        guideRect(m.grid, 216 + column * 323, 0, 321, 34, "0x1d3a56ff")
        guideLabel(m.grid, guideTime(m.windowStart + column * 1800), 230 + column * 323, 5, 290, 26, 18, "0xf6f3e7ff")
    end for
    if m.channels.Count() = 0
        guideRect(m.grid, 0, 40, 1184, 290, "0x142d47ff")
        guideLabel(m.grid, "Your cable system is ready. Create a channel on your PC to get started.", 28, 156, 1120, 42, 23, "0xebcc68ff")
        return
    end if
    firstRow = Int(m.focusRow / 5) * 5
    for row = 0 to 4
        index = firstRow + row
        if index < m.channels.Count()
            channel = m.channels[index]
            y = 40 + row * 58
            stationColor = "0x1d3a56ff"
            if channel.id = m.tunedId and m.watching then stationColor = "0x23514eff"
            if index = m.focusRow then stationColor = "0xebcc68ff"
            guideRect(m.grid, 0, y, 210, 54, stationColor)
            ink = "0xf6f3e7ff"
            if index = m.focusRow then ink = "0x0b1827ff"
            number = channel.number.ToStr()
            if Len(number) < 2 then number = "0" + number
            numberSize = 24
            if channel.type = "antenna" then numberSize = 18
            guideLabel(m.grid, number, 8, y + 11, 64, 34, numberSize, ink)
            guideLabel(m.grid, channel.name, 72, y + 7, 126, 25, 17, ink)
            subtext = "LIVE CHANNEL"
            if channel.type = "antenna" then subtext = "ANTENNA TV ↗"
            if channel.slots.Count() = 0 then subtext = "OFF AIR"
            if channel.id = m.tunedId and m.watching then subtext = "▶ WATCHING"
            guideLabel(m.grid, subtext, 72, y + 32, 126, 19, 11, ink)
            guideRect(m.grid, 216, y, 968, 54, "0x13283dff")
            if m.loadedStart = m.windowStart and channel.listings <> invalid
                for each slot in channel.listings
                    left = slot.start
                    right = slot.end
                    if left < m.windowStart then left = m.windowStart
                    if right > m.windowStart + 5400 then right = m.windowStart + 5400
                    x = 216 + (left - m.windowStart) * 968 / 5400
                    width = (right - left) * 968 / 5400
                    if width >= 2
                        focused = index = m.focusRow and slot.start <= m.focusTime and slot.end > m.focusTime
                        color = "0x24415fff"
                        if slot.kind = "commercial" or slot.kind = "bumper" then color = "0x27384aff"
                        if focused then color = "0xebcc68ff"
                        guideRect(m.grid, x, y, width - 1, 54, color)
                        if focused and width > 5 then guideRect(m.grid, x + 2, y + 2, width - 5, 50, "0xf5dc8aff")
                        ink = "0xf6f3e7ff"
                        if focused then ink = "0x0b1827ff"
                        if width > 60
                            if channel.adultLocked = true
                                blurred = m.grid.createChild("Poster")
                                blurred.uri = "pkg:/images/tuning/blurred-title.png"
                                blurred.translation = [x + 10,y + 7]
                                blurred.width = width - 20
                                if blurred.width > 250 then blurred.width = 250
                                blurred.height = 24
                                blurred.loadDisplayMode = "scaleToFill"
                            else
                                guideLabel(m.grid, slot.title, x + 10, y + 6, width - 20, 25, 19, ink)
                            end if
                            hint = guideTime(slot.start)
                            if slot.start <= m.now and slot.end > m.now then hint = "ON NOW  •  " + Int((slot.end - m.now) / 60 + 1).ToStr() + " MIN LEFT"
                            guideLabel(m.grid, hint, x + 10, y + 33, width - 20, 17, 12, ink)
                        end if
                    end if
                end for
                if channel.listings.Count() = 0 then guideLabel(m.grid, "Off air — add content in Channel Control", 238, y + 16, 900, 28, 18, "0xb1c2d4ff")
            else
                guideLabel(m.grid, "Loading schedule…", 238, y + 16, 900, 28, 18, "0xb1c2d4ff")
            end if
        end if
    end for
    if m.now >= m.windowStart and m.now < m.windowStart + 5400
        lineX = 216 + (m.now - m.windowStart) * 968 / 5400
        guideRect(m.grid, lineX, 32, 2, 296, "0xf57c6aff")
    end if
    if m.playbackError <> invalid and m.playbackError <> ""
        m.status.text = m.playbackError
    else if m.followNow
        m.status.text = "LIVE TV  /  " + (m.focusRow + 1).ToStr() + " OF " + m.channels.Count().ToStr() + " CHANNELS"
    else
        m.status.text = "BROWSING " + guideTime(m.focusTime) + "  /  REPLAY RETURNS TO NOW  /  « » SKIP 90 MIN"
    end if
end sub

sub guideGoNow()
    m.followNow = true
    if m.now > 0
        m.focusTime = m.now
        m.windowStart = Int(m.now / 1800#) * 1800
    end if
end sub

sub guideKeepVisible()
    currentStart = Int(m.now / 1800#) * 1800
    if m.focusTime < m.now then m.focusTime = m.now
    if m.focusTime > m.now + 82800 then m.focusTime = m.now + 82800
    if m.focusTime < m.windowStart or m.focusTime >= m.windowStart + 5400
        m.windowStart = Int(m.focusTime / 1800#) * 1800
    end if
    if m.windowStart < currentStart then m.windowStart = currentStart
end sub

function guideKey(key as string) as boolean
    if key = "play"
        openDemandBrowser()
        return true
    end if
    if key = "OK"
        if m.loadedStart = m.windowStart then onSelected()
        return true
    end if
    if key = "replay"
        guideGoNow()
    else if key = "up" or key = "down"
        if m.channels.Count() = 0 then return true
        if key = "up" then m.focusRow = m.focusRow - 1 else m.focusRow = m.focusRow + 1
        if m.focusRow < 0 then m.focusRow = m.channels.Count() - 1
        if m.focusRow >= m.channels.Count() then m.focusRow = 0
    else if key = "left" or key = "right"
        if m.loadedStart <> m.windowStart then return true
        slot = focusedProgram()
        if slot <> invalid
            if key = "right"
                m.focusTime = slot.end + 0.01#
                m.followNow = false
            else
                m.focusTime = slot.start - 0.01#
                if m.focusTime <= m.now then guideGoNow()
            end if
        else
            if key = "left" then guideGoNow()
        end if
    else if key = "fastforward" or key = "rewind"
        m.followNow = false
        if key = "fastforward" then m.focusTime = m.focusTime + 5400 else m.focusTime = m.focusTime - 5400
        if m.focusTime <= m.now then guideGoNow()
    else
        return false
    end if
    guideKeepVisible()
    drawGuide()
    if m.loadedStart <> m.windowStart then refresh()
    return true
end function
