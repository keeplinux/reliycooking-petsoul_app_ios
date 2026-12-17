import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water LAN photos")
struct WaterLANPhotoTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"
    private let challenge = "00112233445566778899aabbccddeeff"

    private func chunk(
        index: Int = 0,
        total: Int = 2,
        id: Int = 7,
        uptime: Int = 42,
        width: Int = 640,
        height: Int = 480,
        jpeg: Bool = true,
        data: Data = Data([1, 2, 3])
    ) -> WaterLANPhotoChunk {
        WaterLANPhotoChunk(
            id: id,
            uptime: uptime,
            width: width,
            height: height,
            index: index,
            total: total,
            isJPEG: jpeg,
            data: data
        )
    }

    private func plainPhoto(_ object: [String: Any]) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["v": 1, "photo": object])
    }

    @Test("Photo chunk parsing validates format, ranges, and strict base64")
    func chunkParsing() throws {
        let base64 = Data([1, 2, 3]).base64EncodedString()
        let jpeg = try WaterLANWire.photoChunk(fromPlaintext: plainPhoto([
            "id": 7,
            "uptime": 42,
            "width": 640,
            "height": 480,
            "index": 0,
            "total": 2,
            "format": "jpeg",
            "encoding": "base64",
            "data": base64,
        ]))
        #expect(jpeg.id == 7)
        #expect(jpeg.isJPEG)
        #expect(jpeg.data == Data([1, 2, 3]))

        let hex = try WaterLANWire.photoChunk(fromPlaintext: plainPhoto([
            "id": 8,
            "uptime": 43,
            "width": 2,
            "height": 2,
            "index": 0,
            "total": 1,
            "format": "rgb565-rle",
            "encoding": "hex",
            "data": "02f80002e0",
        ]))
        #expect(!hex.isJPEG)
        #expect(hex.data == Data([0x02, 0xF8, 0x00, 0x02, 0xE0]))

        let invalidPhotos: [[String: Any]] = [
            [
                "id": 7, "uptime": 42, "width": 320, "height": 240,
                "index": 0, "total": 1, "format": "jpeg",
                "encoding": "base64", "data": base64,
            ],
            [
                "id": 7, "uptime": 42, "width": 640, "height": 480,
                "index": 0, "total": 1, "format": "jpeg",
                "encoding": "hex", "data": "0102",
            ],
            [
                "id": 7, "uptime": 42, "width": 2, "height": 2,
                "index": 1, "total": 1, "format": "rgb565-rle",
                "encoding": "hex", "data": "02f800",
            ],
            [
                "id": 7, "uptime": 42, "width": 2, "height": 2,
                "index": 0, "total": 33, "format": "rgb565-rle",
                "encoding": "hex", "data": "02f800",
            ],
        ]
        for object in invalidPhotos {
            #expect(throws: WaterLANError.malformedResponse) {
                try WaterLANWire.photoChunk(fromPlaintext: plainPhoto(object))
            }
        }
    }

    @Test("Assembler requires sequential chunks bound to one photo")
    func assembler() throws {
        var first = try WaterLANPhotoAssembler(first: chunk(total: 2, data: Data([1, 2])))
        #expect(!first.isComplete)
        try first.append(chunk(index: 1, total: 2, data: Data([3])))
        #expect(first.isComplete)
        let capture = try first.finish()
        #expect(capture.data == Data([1, 2, 3]))
        #expect(capture.isJPEG)

        var missing = try WaterLANPhotoAssembler(first: chunk(total: 2))
        #expect(throws: WaterLANError.malformedResponse) {
            try missing.append(chunk(index: 0, total: 2, id: 99))
        }
        #expect(throws: WaterLANError.malformedResponse) {
            try missing.finish()
        }
    }

    @Test("Photo lists skip malformed entries and cap at 32")
    func photoListParsing() throws {
        var entries: [[String: Any]] = [
            [
                "id": 7, "uptime": 42, "bytes": 1024,
                "width": 640, "height": 480,
            ],
            [
                "id": "bad", "uptime": 42, "bytes": 1024,
                "width": 640, "height": 480,
            ],
            [
                "id": 8, "uptime": 43, "bytes": 1 << 21,
                "width": 640, "height": 480,
            ],
        ]
        entries.append(contentsOf: (100..<140).map { id in
            [
                "id": id, "uptime": id, "bytes": 100,
                "width": 320, "height": 240,
            ] as [String: Any]
        })
        let plain = try JSONSerialization.data(
            withJSONObject: ["v": 1, "photos": entries]
        )
        let photos = try WaterLANWire.photoList(fromPlaintext: plain)
        #expect(photos.count == 30)
        #expect(photos.first?.id == 7)
        #expect(photos.last?.id == 128)
        #expect(photos.contains { $0.id == 129 } == false)
        #expect(photos.contains { $0.id == 8 } == false)
        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANWire.photoList(fromPlaintext: Data("{}".utf8))
        }
    }

    @Test("Photo commands include an id only for listed photos")
    func photoCommandEncoding() {
        let listed = WaterLANCommand.photo(index: 2, id: 99).jsonObject
        #expect(listed["action"] as? String == "photo")
        #expect(listed["index"] as? Int == 2)
        #expect(listed["id"] as? Int == 99)
        let fresh = WaterLANCommand.photo(index: 0, id: nil).jsonObject
        #expect(fresh["id"] == nil)
        #expect(WaterLANCommand.photoList.jsonObject["action"] as? String == "photoList")
    }

    @Test("RGB565 RLE expands runs, rejects zero runs, and must fill the frame")
    func rleDecode() throws {
        let rgba = try WaterLANPhotoDecoder.decodeRGB565RLE(
            Data([2, 0xF8, 0x00, 2, 0x07, 0xE0]),
            width: 2,
            height: 2
        )
        #expect(Array(rgba) == [
            255, 0, 0, 255,
            255, 0, 0, 255,
            0, 255, 0, 255,
            0, 255, 0, 255,
        ])
        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANPhotoDecoder.decodeRGB565RLE(
                Data([0, 0, 0]),
                width: 2,
                height: 2
            )
        }
        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANPhotoDecoder.decodeRGB565RLE(
                Data([1, 0, 0]),
                width: 2,
                height: 2
            )
        }
    }

    @Test("The photo model reports chunk progress and surfaces failures")
    @MainActor
    func model() async throws {
        let capture = WaterLANPhotoCapture(
            id: 7,
            uptime: 42,
            width: 2,
            height: 2,
            isJPEG: false,
            data: Data([2, 0xF8, 0x00, 2, 0x07, 0xE0])
        )
        let summary = WaterLANPhotoSummary(
            id: 7,
            uptime: 42,
            bytes: 6,
            width: 2,
            height: 2
        )
        let fake = FakePhotoRequester(result: .success(capture), list: [summary])
        let model = WaterPhotoModel(
            credential: DeviceCredential(ip: "192.168.1.20", token: token)!,
            sn: sn,
            requester: fake
        )
        model.capture()
        #expect(await waitUntil { model.stage == .ready && !model.isLoadingList })
        #expect(model.photo == capture)
        #expect(fake.calls == 1)
        #expect(fake.requestedIDs == [nil])
        #expect(model.photos == [summary])

        model.fetch(id: 7)
        #expect(await waitUntil { fake.requestedIDs == [nil, 7] && model.stage == .ready })
        #expect(model.photo == capture)
        #expect(fake.calls == 2)

        fake.result = .failure(.deviceRefused)
        model.capture()
        #expect(await waitUntil { model.stage == .failed })
        #expect(model.message == WaterLANError.deviceRefused.errorDescription)
        #expect(fake.calls == 3)
    }

    @MainActor
    private func waitUntil(
        timeout: TimeInterval = 1.5,
        _ condition: @MainActor () -> Bool
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(5))
        }
        return condition()
    }
}

@MainActor
private final class FakePhotoRequester: WaterLANPhotoCapturing {
    var result: Result<WaterLANPhotoCapture, WaterLANError>
    var list: [WaterLANPhotoSummary]
    private(set) var calls = 0
    private(set) var requestedIDs: [Int?] = []

    init(
        result: Result<WaterLANPhotoCapture, WaterLANError>,
        list: [WaterLANPhotoSummary] = []
    ) {
        self.result = result
        self.list = list
    }

    func listPhotos(
        credential: DeviceCredential,
        sn: String
    ) async throws -> [WaterLANPhotoSummary] {
        list
    }

    func fetchPhoto(
        credential: DeviceCredential,
        sn: String,
        id: Int?,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterLANPhotoCapture {
        calls += 1
        requestedIDs.append(id)
        onProgress(2, 2)
        return try result.get()
    }
}
