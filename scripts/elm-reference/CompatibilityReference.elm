port module CompatibilityReference exposing (main)

import DataviewTaskCompletion exposing (DataviewTaskCompletion)
import Date
import Json.Decode as Decode
import Json.Encode as Encode
import MarkdownFile
import Set
import TagList
import TaskItem exposing (AutoCompletion(..), Completion(..), TaskItem)
import TaskList
import Time
import TsJson.Decode as TsDecode


port result : Encode.Value -> Cmd msg


main : Program Decode.Value () Never
main =
    Platform.worker
        { init = init
        , update = \message _ -> never message
        , subscriptions = \_ -> Sub.none
        }


init : Decode.Value -> ( (), Cmd Never )
init flags =
    case Decode.decodeValue (Decode.list caseDecoder) flags of
        Ok cases ->
            ( (), result (Encode.list identity cases) )

        Err error ->
            ( (), result (Encode.object [ ( "error", Encode.string (Decode.errorToString error) ) ]) )


caseDecoder : Decode.Decoder Encode.Value
caseDecoder =
    Decode.map3 parseCase
        (Decode.field "id" Decode.string)
        (Decode.field "dataview" (TsDecode.decoder DataviewTaskCompletion.decoder))
        (TsDecode.decoder MarkdownFile.decoder)


parseCase : String -> DataviewTaskCompletion -> MarkdownFile.MarkdownFile -> Encode.Value
parseCase id dataview file =
    Encode.object
        [ ( "id", Encode.string id )
        , ( "tasks"
          , TaskList.fromMarkdown dataview file
                |> TaskList.topLevelTasks
                |> Encode.list encodeTask
          )
        ]


encodeTask : TaskItem -> Encode.Value
encodeTask task =
    Encode.object
        (taskFields task
            ++ [ ( "subtasks", Encode.list (taskFields >> Encode.object) (TaskItem.descendantTasks task) ) ]
        )


taskFields : TaskItem -> List ( String, Encode.Value )
taskFields task =
    let
        -- TaskItem.tags and completedPosix also consider descendants.
        -- Keep each row independent and preserve a completion at epoch zero.
        fields =
            TaskItem.fields task

        completedAt =
            case TaskItem.completion task of
                CompletedAt time ->
                    Encode.int (Time.posixToMillis time)

                _ ->
                    Encode.null
    in
    [ ( "line", Encode.int (TaskItem.lineNumber task - 1) )
    , ( "title", Encode.string (TaskItem.title task) )
    , ( "tags", Encode.list Encode.string (Set.toList (Set.fromList (TagList.toStrings fields.tags))) )
    , ( "due", Maybe.withDefault Encode.null (Maybe.map (Date.toIsoString >> Encode.string) (TaskItem.due task)) )
    , ( "done", Encode.bool (TaskItem.isCompleted task) )
    , ( "completedAt", completedAt )
    , ( "autoComplete", Encode.bool (fields.autoComplete == TrueSpecified) )
    ]
