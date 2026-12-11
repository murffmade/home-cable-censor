sub initAdultControls()
    m.adultUnlocked = false
    m.adultSnow = false
    m.adultHashBusy = false
    m.afterParentAction = ""
    m.adultPinHash = ""
    registry = CreateObject("roRegistrySection", "HomeCableCensorParents")
    if registry.Exists("adultPinHash") then m.adultPinHash = registry.Read("adultPinHash")
end sub

function protectAdultChannels(channels as object, unlocked as boolean) as object
    result = []
    for each original in channels
        channel = original
        if channel.adult = true and not unlocked
            channel = ParseJson(FormatJson(original), "d")
            channel.adultLocked = true
            channel.graphics = invalid
            for each list in [channel.slots, channel.listings]
                if list <> invalid
                    for each slot in list
                        slot.title = "Locked program"
                        slot.description = "Enter the hidden-channel PIN to view program details."
                        slot.posterUrl = ""
                        slot.seriesPosterUrl = ""
                        slot.seriesTitle = ""
                        slot.seriesDescription = ""
                        slot.contentRating = ""
                        slot.genres = []
                        slot.year = invalid
                        slot.url = ""
                    end for
                end if
            end for
        end if
        result.Push(channel)
    end for
    return result
end function

sub enforceAdultAccess()
    if not m.vodPlaying and not m.vodOpen then return
    allowed = false
    for each channel in m.channels
        if channel.id = m.tunedId and channel.adultLocked <> true then allowed = true
    end for
    if allowed then return
    m.vodPlaying = false
    m.vodOpen = false
    m.vodReady = false
    m.vodData = invalid
    m.vodDetails.control = "stop"
    m.top.findNode("onDemandPage").visible = false
    m.video.control = "stop"
    m.video.mute = false
    releaseVideo()
end sub

sub showAdultSnow(channel as object)
    if not m.adultSnow
        m.video.control = "stop"
        releaseVideo()
    end if
    m.adultSnow = true
    m.channelGraphics = invalid
    m.networkGraphics.visible = false
    m.bannerSlot = invalid
    updateBannerArtwork()
    m.top.findNode("bannerChannel").text = channel.number.ToStr() + " / " + channel.name
    m.top.findNode("bannerTitle").text = "Hidden channel locked / Press OK to enter PIN"
    paintTuning()
end sub

sub adultSettings()
    if not m.parentUnlocked
        m.afterParentAction = "adult"
        beginParentalCode("unlock")
        return
    end if
    dialog = CreateObject("roSGNode", "Dialog")
    dialog.title = "Hidden channel PIN"
    dialog.message = "Hidden titles and video stay obscured until this four-digit PIN is entered. Hidden access resets when Home Cable closes."
    if m.adultPinHash = ""
        dialog.buttons = ["Set numeric PIN", "Cancel"]
    else
        action = "Unlock hidden channels"
        if m.adultUnlocked then action = "Lock hidden channels now"
        dialog.buttons = [action, "Change numeric PIN", "Cancel"]
    end if
    dialog.observeField("buttonSelected", "onAdultSetting")
    m.top.dialog = dialog
end sub

sub onAdultSetting()
    dialog = m.top.dialog
    choice = dialog.buttonSelected
    dialog.close = true
    if m.adultPinHash = ""
        if choice = 0 then beginAdultPin("new")
    else if choice = 0
        if m.adultUnlocked
            m.adultUnlocked = false
            refresh()
        else
            beginAdultPin("unlock")
        end if
    else if choice = 1
        beginAdultPin("change")
    end if
end sub

sub beginAdultPin(mode as string)
    m.adultPinMode = mode
    dialog = CreateObject("roSGNode", "StandardPinPadDialog")
    dialog.title = "Enter hidden channel PIN"
    dialog.textEditBox.maxTextLength = 4
    if dialog.textEditBox.hasField("secureMode") then dialog.textEditBox.secureMode = true
    dialog.buttons = ["Continue", "Cancel"]
    if mode = "new" then dialog.title = "Choose a four-digit hidden-channel PIN"
    if mode = "confirm" then dialog.title = "Confirm your four-digit hidden-channel PIN"
    if mode = "change" then dialog.title = "Enter your current hidden-channel PIN"
    if mode = "unlock" and m.adultPinHash = ""
        dialog.title = "No hidden-channel PIN configured"
        dialog.message = ["Set one in Guide > * Settings > Parental controls > Hidden channel PIN."]
        dialog.buttons = ["Close"]
    end if
    dialog.observeField("buttonSelected", "onAdultPinEntry")
    m.top.dialog = dialog
end sub

sub onAdultPinEntry()
    dialog = m.top.dialog
    if dialog.buttonSelected <> 0 or (m.adultPinMode = "unlock" and m.adultPinHash = "")
        dialog.pin = ""
        dialog.close = true
        return
    end if
    pin = dialog.pin
    valid = Len(pin) = 4
    for i = 1 to Len(pin)
        digit = Mid(pin,i,1)
        if digit < "0" or digit > "9" then valid = false
    end for
    if not valid
        dialog.title = "Enter exactly four numbers"
        return
    end if
    m.adultHashBusy = true
    m.parentHashRequest++
    m.parentHashTask.control = "stop"
    m.parentHashTask.code = pin
    m.parentHashTask.request = m.parentHashRequest
    m.parentHashTask.control = "run"
    dialog.pin = ""
    dialog.close = true
end sub

sub onAdultHash(result as dynamic)
    if result = invalid then return
    if result.request <> m.parentHashRequest then return
    m.adultHashBusy = false
    m.parentHashTask.code = ""
    hash = result.hash
    if hash = invalid or Len(hash) <> 64 then return
    if m.adultPinMode = "new"
        m.adultNewHash = hash
        beginAdultPin("confirm")
    else if m.adultPinMode = "confirm"
        if hash = m.adultNewHash
            registry = CreateObject("roRegistrySection", "HomeCableCensorParents")
            registry.Write("adultPinHash", hash)
            registry.Flush()
            m.adultPinHash = hash
            m.adultNewHash = ""
            m.status.text = "Hidden PIN saved. Enter it to unlock hidden channels."
        else
            beginAdultPin("new")
            m.top.dialog.title = "PINs did not match. Choose your PIN again."
        end if
    else if hash = m.adultPinHash
        if m.adultPinMode = "change"
            beginAdultPin("new")
        else
            m.adultUnlocked = true
            m.adultSnow = false
            setTuning(false)
            m.slotKey = ""
            refresh()
        end if
    else
        beginAdultPin(m.adultPinMode)
        m.top.dialog.title = "Incorrect PIN. Try again."
    end if
end sub
